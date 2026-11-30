import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { ensureTherapistVendors } from '../src/services/therapistVendors';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
const PDF = Buffer.from('%PDF-1.4\n%test file\n');
let dir = '';
const users: Record<string, string> = {};

type Method = 'get' | 'post' | 'put';
const as = (role: string, method: Method, url: string, body?: object) => {
  const r = api()[method](url).set('x-demo-user', users[role]);
  return body ? r.send(body) : r;
};
const uploadAs = (role: string, url: string, data: Buffer = PDF) => api().post(url).set('x-demo-user', users[role]).set('Content-Type', 'application/octet-stream').send(data);
const contract = async (role = 'FINANCE_MANAGER') => (await uploadAs(role, '/api/vendor-uploads?name=contract.pdf').expect(201)).body.id as number;
const therapistBody = (contractFileId: number | null, over: object = {}) => ({
  name: 'מטפלת לדוגמה', kind: 'THERAPIST', contacts: [], therapist: { phone: '050-1', email: 'th@example.com', pricePerSession: 300, active: true }, contractFileId, ...over,
});
const mkRegular = async (over: object = {}) => (await as('FINANCE_MANAGER', 'post', '/api/vendors', { name: 'ספק ציוד', kind: 'REGULAR', contacts: [], ...over }).expect(201)).body;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-vendors-'));
  process.env.UPLOADS_DIR = dir;
});
beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  await resetDb();
  await ensureDefaultUsers();
  await ensureDefaultTemplates();
  // המשתמשים נוצרים מחדש בכל בדיקה. לכל תפקיד לוקחים את הראשון
  for (const u of await prisma.appUser.findMany({ orderBy: { id: 'desc' } })) users[u.role] = String(u.id);
  process.env.AUTH_DISABLED = '0';
});
afterAll(async () => {
  process.env.AUTH_DISABLED = '1';
  fs.rmSync(dir, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('ספקים: כרטיסים', () => {
  it('בפתיחת כרטיס מטפל חובה חוזה חתום, ונוצר מטפל שאפשר לשייך לטיפול', async () => {
    const missing = await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(null)).expect(400);
    expect(missing.body.error.details.fields.contractFileId).toBeTruthy();
    const r = await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract())).expect(201);
    expect(r.body).toMatchObject({ kind: 'THERAPIST', domainName: 'טיפול', missingContract: false });
    expect(r.body.files).toHaveLength(1);
    const t = await prisma.therapist.findFirstOrThrow({ where: { vendorId: r.body.id } });
    expect(t).toMatchObject({ fullName: 'מטפלת לדוגמה', type: 'PRIVATE', pricePerSession: 300 });
  });

  it('אי אפשר לשייך חוזה שכבר שייך לכרטיס, או שהעלה משתמש אחר, ולא נשאר כרטיס חצוי', async () => {
    const used = await contract();
    await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(used)).expect(201);
    await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(used, { name: 'שנייה' })).expect(400);
    const others = await contract('SOCIAL_WORKER');
    await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(others, { name: 'שלישית' })).expect(400);
    expect(await prisma.vendor.count()).toBe(1);
    expect(await prisma.therapist.count()).toBe(1);
  });

  it('עריכה: אנשי קשר, תחום ופרטי המטפל. סוג הספק לא משתנה', async () => {
    const meta = (await as('FINANCE_MANAGER', 'post', '/api/vendor-domains', { name: 'כיבוד' }).expect(201)).body;
    const v = await mkRegular({ domainId: meta.domains[0].id, contacts: [{ name: 'דנה', role: 'מכירות', phone: '050', email: '' }] });
    expect(v).toMatchObject({ domainName: 'כיבוד', contacts: [{ name: 'דנה', email: null }] });
    const u = await as('FINANCE_MANAGER', 'put', `/api/vendors/${v.id}`, { name: 'שם חדש', kind: 'REGULAR', domainId: null, contacts: [], redFlag: true }).expect(200);
    expect(u.body).toMatchObject({ name: 'שם חדש', domainName: null, redFlag: true, contacts: [] });
    await as('FINANCE_MANAGER', 'put', `/api/vendors/${v.id}`, { name: 'x', kind: 'THERAPIST', contacts: [] }).expect(400);

    const th = (await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract())).expect(201)).body;
    await as('FINANCE_MANAGER', 'put', `/api/vendors/${th.id}`, therapistBody(null, { name: 'שם אחר', therapist: { phone: null, email: null, pricePerSession: 340, active: false } })).expect(200);
    expect(await prisma.therapist.findFirstOrThrow({ where: { vendorId: th.id } })).toMatchObject({ fullName: 'שם אחר', pricePerSession: 340, active: false });
  });

  it('תחום "טיפול" שמור, ואי אפשר לפתוח שני תחומים באותו שם', async () => {
    await as('FINANCE_MANAGER', 'post', '/api/vendor-domains', { name: 'טיפול' }).expect(400);
    await as('FINANCE_MANAGER', 'post', '/api/vendor-domains', { name: 'הסעות' }).expect(201);
    await as('FINANCE_MANAGER', 'post', '/api/vendor-domains', { name: 'הסעות' }).expect(400);
  });

  it('ספק מרובה מטפלים: מטפלים, קורות חיים ותעודות לפי מטפל', async () => {
    const v = (await as('FINANCE_MANAGER', 'post', '/api/vendors', { name: 'מכון לדוגמה', kind: 'MULTI_THERAPIST', contacts: [], contractFileId: await contract() }).expect(201)).body;
    const withT = (await as('SOCIAL_WORKER', 'post', `/api/vendors/${v.id}/therapists`, { fullName: 'מטפל במכון', pricePerSession: 250 }).expect(201)).body;
    const t = withT.therapists[0];
    expect((await prisma.therapist.findUniqueOrThrow({ where: { id: t.id } })).type).toBe('SMAT');
    await uploadAs('SOCIAL_WORKER', `/api/vendors/${v.id}/files?category=THERAPIST_CV&name=cv.pdf`).expect(400); // בלי מטפל
    const after = (await uploadAs('SOCIAL_WORKER', `/api/vendors/${v.id}/files?category=THERAPIST_CV&therapist=${t.id}&name=cv.pdf`).expect(201)).body;
    expect(after.therapists[0].files.map((f: { category: string }) => f.category)).toEqual(['THERAPIST_CV']);
    expect(after.files.map((f: { category: string }) => f.category)).toEqual(['VENDOR_CONTRACT']);
    const other = (await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract(), { name: 'אחר' })).expect(201)).body;
    await uploadAs('SOCIAL_WORKER', `/api/vendors/${other.id}/files?category=THERAPIST_CV&therapist=${t.id}&name=cv.pdf`).expect(404);
    await as('SOCIAL_WORKER', 'post', `/api/vendors/${other.id}/therapists`, { fullName: 'x', pricePerSession: 1 }).expect(409);
  });
});

describe('ספקים: הרשאות', () => {
  it('עו"סית רואה רק ספקי טיפול, בלי דגלים, ולא יכולה לגעת בספק רגיל', async () => {
    const regular = await mkRegular({ redFlag: true });
    const th = (await as('SOCIAL_WORKER', 'post', '/api/vendors', therapistBody(await contract('SOCIAL_WORKER'))).expect(201)).body;
    for (const role of ['SOCIAL_WORKER', 'LEAD_SOCIAL_WORKER']) {
      const list = (await as(role, 'get', '/api/vendors').expect(200)).body;
      expect(list.items.map((v: { id: number }) => v.id)).toEqual([th.id]);
      expect(list.items[0]).not.toHaveProperty('redFlag');
      expect(list.meta.creatableKinds).toEqual(['THERAPIST']);
      await as(role, 'get', `/api/vendors/${regular.id}`).expect(404);
      await as(role, 'put', `/api/vendors/${regular.id}`, { name: 'x', kind: 'REGULAR', contacts: [] }).expect(404);
      await as(role, 'post', `/api/vendors/${regular.id}/guidelines`).expect(404);
      await uploadAs(role, `/api/vendors/${regular.id}/files?category=VENDOR_CONTRACT&name=a.pdf`).expect(404);
    }
    // סינון לפי דגל לא מגלה דגלים
    expect((await as('SOCIAL_WORKER', 'get', '/api/vendors?flag=red')).body.items.map((v: { id: number }) => v.id)).toEqual([th.id]);
    await as('SOCIAL_WORKER', 'post', '/api/vendors', { name: 'x', kind: 'REGULAR', contacts: [] }).expect(403);
    await as('SOCIAL_WORKER', 'post', '/api/vendors', { name: 'x', kind: 'MULTI_THERAPIST', contacts: [], contractFileId: await contract('SOCIAL_WORKER') }).expect(403);
    await as('SOCIAL_WORKER', 'put', `/api/vendors/${th.id}`, therapistBody(null, { redFlag: true })).expect(403);
    await as('LEAD_SOCIAL_WORKER', 'post', '/api/vendor-domains', { name: 'x' }).expect(403);
  });

  it('עו"סית לא מוחקת דגל קיים בעריכה', async () => {
    const th = (await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract(), { blackFlag: true })).expect(201)).body;
    await as('SOCIAL_WORKER', 'put', `/api/vendors/${th.id}`, therapistBody(null, { name: 'עודכן' })).expect(200);
    expect(await prisma.vendor.findUniqueOrThrow({ where: { id: th.id } })).toMatchObject({ name: 'עודכן', blackFlag: true });
  });

  it('רשימת המטופלים מוצגת רק למי שמורשה לראות שפ"ח', async () => {
    const th = (await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract())).expect(201)).body;
    const therapist = await prisma.therapist.findFirstOrThrow({ where: { vendorId: th.id } });
    const member = await prisma.member.create({ data: { firstName: 'מטופל', lastName: 'בדוי', phone: '050-8880001', phoneNormalized: '0508880001', gender: 'MALE', joinDate: new Date() } });
    await prisma.psychologicalTreatment.create({ data: { memberId: member.id, track: 'PRIVATE', status: 'ACTIVE', approvedSessions: 10, currentTherapistId: therapist.id, startDate: new Date() } });
    const sw = (await as('SOCIAL_WORKER', 'get', `/api/vendors/${th.id}`).expect(200)).body.vendor;
    expect(sw.therapists[0].patients).toMatchObject([{ memberName: 'מטופל בדוי', status: 'ACTIVE', current: true }]);
    for (const role of ['FINANCE_MANAGER', 'GENERAL_MANAGER']) {
      const res = await as(role, 'get', `/api/vendors/${th.id}`).expect(200);
      expect(res.body.vendor.therapists[0].patients).toBeNull();
      expect(JSON.stringify(res.body)).not.toContain('מטופל בדוי');
    }
  });

  it('שאר התפקידים לא מגיעים לאזור הספקים', async () => {
    for (const role of ['NURSE', 'MEDIATOR', 'IDENTITY_COORDINATOR', 'WORKSHOP_MANAGER', 'PROGRAM_COORDINATOR', 'INTAKE_COORDINATOR']) {
      await as(role, 'get', '/api/vendors').expect(403);
      await uploadAs(role, '/api/vendor-uploads?name=a.pdf').expect(403);
    }
  });

  it('קובץ של ספק יורד רק דרך נתיב הספקים, ורק של אותו ספק', async () => {
    const regular = await mkRegular();
    const withFile = (await uploadAs('FINANCE_MANAGER', `/api/vendors/${regular.id}/files?category=VENDOR_CONTRACT&name=a.pdf`).expect(201)).body;
    const fileId = withFile.files[0].id;
    await as('FINANCE_MANAGER', 'get', `/api/vendors/${regular.id}/files/${fileId}/download`).expect(200);
    // נתיב הקבצים של השפ"ח לא מגיש קבצי ספקים, גם לא חוזה שעוד לא שויך
    await as('SOCIAL_WORKER', 'get', `/api/files/${fileId}/download`).expect(404);
    await as('SOCIAL_WORKER', 'get', `/api/files/${await contract()}/download`).expect(404);
    await as('SOCIAL_WORKER', 'get', `/api/vendors/${regular.id}/files/${fileId}/download`).expect(404);
    const th = (await as('FINANCE_MANAGER', 'post', '/api/vendors', therapistBody(await contract())).expect(201)).body;
    await as('SOCIAL_WORKER', 'get', `/api/vendors/${th.id}/files/${fileId}/download`).expect(404);
  });
});

describe('ספקים: מייל הנחיות', () => {
  it('למטפל רק אחרי חוזה חתום, ונדרשת כתובת מייל. ההודעה נשמרת בתיבת היוצאות', async () => {
    await prisma.therapist.create({ data: { fullName: 'ללא חוזה', type: 'PRIVATE', pricePerSession: 100, email: 'no@example.com' } });
    expect(await ensureTherapistVendors()).toBe(1);
    expect(await ensureTherapistVendors()).toBe(0);
    const v = await prisma.vendor.findFirstOrThrow({ where: { name: 'ללא חוזה' } });
    expect((await as('FINANCE_MANAGER', 'post', `/api/vendors/${v.id}/guidelines`).expect(409)).body.error.code).toBe('NO_CONTRACT');
    await uploadAs('FINANCE_MANAGER', `/api/vendors/${v.id}/files?category=VENDOR_CONTRACT&name=a.pdf`).expect(201);
    const sent = await as('FINANCE_MANAGER', 'post', `/api/vendors/${v.id}/guidelines`).expect(200);
    expect(sent.body.guidelinesSentAt).toBeTruthy();
    expect(await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'vendor.guidelines.therapist' } })).toMatchObject({ toAddress: 'no@example.com', relatedType: 'VENDOR' });

    const noMail = await mkRegular();
    expect((await as('FINANCE_MANAGER', 'post', `/api/vendors/${noMail.id}/guidelines`).expect(409)).body.error.code).toBe('NO_EMAIL');
  });

  it('מטפלי סמט קיימים מתאספים לכרטיס אחד', async () => {
    for (const name of ['א', 'ב']) await prisma.therapist.create({ data: { fullName: name, type: 'SMAT', pricePerSession: 100 } });
    await ensureTherapistVendors();
    const vendors = await prisma.vendor.findMany({ include: { therapists: true } });
    expect(vendors).toHaveLength(1);
    expect(vendors[0]).toMatchObject({ name: 'סמט', kind: 'MULTI_THERAPIST' });
    expect(vendors[0].therapists).toHaveLength(2);
  });

  it('מטפל שנוצר דרך נתיב המטפלים של השפ"ח מקבל כרטיס ספק, ושינוי שמו מעדכן את הכרטיס', async () => {
    const t = (await as('LEAD_SOCIAL_WORKER', 'post', '/api/therapists', { fullName: 'מטפל ישן', type: 'PRIVATE', pricePerSession: 200 }).expect(201)).body;
    await as('LEAD_SOCIAL_WORKER', 'put', `/api/therapists/${t.id}`, { fullName: 'שם מעודכן', type: 'PRIVATE', pricePerSession: 200 }).expect(200);
    expect((await prisma.vendor.findMany()).map((v) => v.name)).toEqual(['שם מעודכן']);
  });
});
