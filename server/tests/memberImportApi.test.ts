import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath, requiredLevel } from '../src/auth/permissions';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

/** מסך ייבוא החברים: הרשאה, בדיקה מקדימה, אישור וגיבוי (נתונים בדויים בלבד) */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });
const backups = path.join(os.tmpdir(), `crm-import-test-${process.pid}`);
const HEADER = 'סטטוס,שם פרטי,שם משפחה,טלפון,תאריך לידה,מין';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\n');
const FILE = csv('חבר פעיל,דנה,בדויה,525700901,12/02/1998,נקבה', 'חבר לא פעיל,רן,בדוי,0525700902,03/09/1992,זכר');

beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  process.env.BACKUP_DIR = backups;
  fs.rmSync(backups, { recursive: true, force: true });
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; fs.rmSync(backups, { recursive: true, force: true }); });

describe('הרשאות', () => {
  it('הנתיבים באזור "חברים" ודורשים ניהול', () => {
    for (const p of ['/members/import', '/members/import/preview']) {
      expect(areaOfPath(p)).toBe('members');
      expect(requiredLevel('POST', p)).toBe(3);
    }
  });

  it.each([['GENERAL_MANAGER', 200], ['DEMO_ADMIN', 200], ['LEAD_SOCIAL_WORKER', 403], ['SOCIAL_WORKER', 403], ['WORKSHOP_MANAGER', 403], ['INTAKE_COORDINATOR', 403], ['NURSE', 403], ['PROGRAM_COORDINATOR', 403], ['FINANCE_MANAGER', 403]])(
    '%s: בדיקה מקדימה -> %i, ואישור לא כותב כלום בלי הרשאה',
    async (role, status) => {
      process.env.AUTH_DISABLED = '0';
      expect((await api().post('/api/members/import/preview').set(as(role)).send({ csv: FILE })).status).toBe(status);
      const apply = await api().post('/api/members/import').set(as(role)).send({ csv: FILE, expectedCreated: 2 });
      expect(apply.status).toBe(status === 200 ? 201 : 403);
      expect(await prisma.member.count()).toBe(status === 200 ? 2 : 0);
    },
  );
});

describe('בדיקה מקדימה ואישור', () => {
  it('בדיקה מקדימה לא כותבת ולא מגבה, והדוח בלי נתונים אישיים', async () => {
    const res = await api().post('/api/members/import/preview').send({ csv: FILE }).expect(200);
    expect(res.body).toMatchObject({ applied: false, rows: 2, created: 2 });
    expect(JSON.stringify(res.body)).not.toMatch(/דנה|בדויה|525700901/);
    expect(await prisma.member.count()).toBe(0);
    expect(fs.existsSync(backups)).toBe(false);
  });

  it('אישור עם מספר שלא תואם לבדיקה המקדימה נדחה, ולא נכתב דבר ולא נוצר גיבוי', async () => {
    const res = await api().post('/api/members/import').send({ csv: FILE, expectedCreated: 5 }).expect(409);
    expect(res.body.error.code).toBe('IMPORT_CHANGED');
    expect(await prisma.member.count()).toBe(0);
    expect(fs.existsSync(backups)).toBe(false);
    await api().post('/api/members/import').send({ csv: FILE }).expect(400); // בלי expectedCreated
  });

  it('אישור תקין: נכתב, נוצר גיבוי של המסד לפני הכתיבה, והדוח מחזיר את שם הקובץ בלבד', async () => {
    await prisma.member.create({ data: { firstName: 'קיים', lastName: 'לפני', phone: '0500000000', phoneNormalized: '0500000000', joinDate: new Date() } });
    const res = await api().post('/api/members/import').send({ csv: FILE, expectedCreated: 2 }).expect(201);
    expect(res.body).toMatchObject({ applied: true, created: 2 });
    expect(path.basename(res.body.backup)).toBe(res.body.backup);
    const file = path.join(backups, res.body.backup);
    expect(fs.statSync(file).size).toBeGreaterThan(10_000);
    expect(await prisma.member.count()).toBe(3);
  });

  it('ריצה חוזרת: אין מה ליצור, ולכן גם לא נוצר גיבוי נוסף', async () => {
    await api().post('/api/members/import').send({ csv: FILE, expectedCreated: 2 }).expect(201);
    const before = fs.readdirSync(backups).length;
    const again = await api().post('/api/members/import').send({ csv: FILE, expectedCreated: 0 }).expect(201);
    expect(again.body).toMatchObject({ created: 0, alreadyExist: 2, backup: null });
    expect(fs.readdirSync(backups).length).toBe(before);
  });

  it('מיפוי סטטוס שנבחר במסך מגיע לשרת', async () => {
    const file = csv('חבר מרחוק,שמעון,בדוי,0525700903,,זכר');
    expect((await api().post('/api/members/import/preview').send({ csv: file }).expect(200)).body).toMatchObject({ created: 0, skipped: { unmappedStatus: { 'חבר מרחוק': 1 } } });
    const res = await api().post('/api/members/import').send({ csv: file, expectedCreated: 1, statusMap: { 'חבר מרחוק': 'INACTIVE' } }).expect(201);
    expect(res.body.created).toBe(1);
    expect((await prisma.member.findFirstOrThrow()).status).toBe('INACTIVE');
  });
});

describe('קבצים לא תקינים וגודל', () => {
  it('חסרה עמודה, קובץ ריק או שדה csv חסר: שגיאה ברורה ובלי כתיבה', async () => {
    const missing = await api().post('/api/members/import/preview').send({ csv: 'שם פרטי,טלפון\nדנה,0525700901' }).expect(400);
    expect(missing.body.error).toMatchObject({ code: 'IMPORT_INVALID' });
    expect(missing.body.error.message).toMatch(/שם משפחה/);
    await api().post('/api/members/import/preview').send({ csv: '' }).expect(400);
    await api().post('/api/members/import/preview').send({}).expect(400);
    expect(await prisma.member.count()).toBe(0);
  });

  it('קובץ של יותר מ-1MB (למשל סיכומי פגישות ארוכים) מתקבל, ויותר מ-5MB נדחה', async () => {
    const filler = 'א'.repeat(1_600); // 2 בתים לכל אות
    const big = csv(...Array.from({ length: 700 }, (_, i) => `חבר פעיל,שם${i},משפחה,05257${String(i).padStart(5, '0')},,זכר,${filler}`));
    expect(Buffer.byteLength(big)).toBeGreaterThan(1_048_576);
    expect((await api().post('/api/members/import/preview').send({ csv: big }).expect(200)).body.created).toBe(700);
    const huge = 'x'.repeat(6 * 1024 * 1024);
    await api().post('/api/members/import/preview').send({ csv: huge }).expect(413);
  });

  it('יותר מ-5000 שורות נדחה', async () => {
    const many = csv(...Array.from({ length: 5_001 }, (_, i) => `חבר פעיל,ש${i},מ,0525${String(i).padStart(6, '0')},,זכר`));
    expect((await api().post('/api/members/import/preview').send({ csv: many }).expect(400)).body.error.code).toBe('IMPORT_INVALID');
  });

  it('בקשות רגילות אחרות עדיין מוגבלות ל-1MB', async () => {
    const res = await api().post('/api/members').send({ firstName: 'א', lastName: 'ב', phone: '0525700999', note: 'x'.repeat(1_200_000) });
    expect(res.status).toBe(413);
  });
});
