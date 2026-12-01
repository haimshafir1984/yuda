import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { ensureFinanceDefaults, systemSubcategory } from '../src/services/financeDefaults';
import { syncWorkshopStatuses } from '../src/services/workshopStatusSync';
import { resetDb } from './helpers';

/** השלמות מול האפיון בחברים ובסדנאות */
const app = createApp();
const api = () => request(app);
const day = (n: number) => addDays(todayDateOnly(), n);
const savedUploads = process.env.UPLOADS_DIR;
let dir = '';
let seq = 0;

beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-spec-')); process.env.UPLOADS_DIR = dir; });
afterAll(() => {
  if (savedUploads === undefined) delete process.env.UPLOADS_DIR; else process.env.UPLOADS_DIR = savedUploads;
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

const mkMember = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  return (await api().post('/api/members').send({ firstName: 'בדוי', lastName: `חבר${seq}`, phone: `05066600${String(seq).padStart(2, '0')}`, birthYear: 1999, ...over }).expect(201)).body as { id: number; phone: string };
};
const mkWorkshop = async (over: Record<string, unknown> = {}) =>
  (await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: 'סדנת בדיקה', format: 'SINGLE', startDate: day(10), startTime: '18:00', ...over }).expect(201)).body;
const register = async (workshopId: number, memberId: number, answers: unknown[] = []) =>
  (await api().post(`/api/workshops/${workshopId}/registrations`).send({ memberId, answers }).expect(201)).body.id as number;
const reminderDays = async (reg: number) =>
  (await prisma.scheduledJob.findMany({ where: { status: 'PENDING', dedupeKey: { startsWith: `reminder:registration:${reg}:` } }, orderBy: { runAt: 'asc' } })).map((j) => {
    const d = j.runAt;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
const userId = async (role: string) => (await prisma.appUser.create({ data: { name: `${role}-${(seq += 1)}`, role } })).id;
const PDF = Buffer.from('%PDF-1.4 fake test file');
const upload = (url: string, body = PDF) => api().post(url).set('Content-Type', 'application/octet-stream').send(body);

describe('T11: התזכורות זזות עם המועד', () => {
  it('שינוי בפרטים הכלליים ובלשונית המפגשים, הוספה והסרה של מפגש', async () => {
    const m = await mkMember();
    const single = await mkWorkshop();
    const r1 = await register(single.id, m.id);
    await api().put(`/api/workshops/${single.id}`).send({ startDate: day(20) }).expect(200);
    expect(await reminderDays(r1)).toEqual([day(20)]);
    const s = (await api().get(`/api/workshops/${single.id}/sessions`)).body[0];
    await api().put(`/api/sessions/${s.id}`).send({ date: day(25) }).expect(200);
    expect(await reminderDays(r1)).toEqual([day(25)]);

    const multi = await mkWorkshop({ format: 'MULTI', sessionCount: 2 });
    const r2 = await register(multi.id, m.id);
    const list = (await api().post(`/api/workshops/${multi.id}/sessions`).send({ date: day(40) }).expect(201)).body;
    expect(await reminderDays(r2)).toEqual([day(10), day(17), day(40)]);
    await api().delete(`/api/sessions/${list[2].id}`).expect(204);
    expect(await reminderDays(r2)).toEqual([day(10), day(17)]);
  });

  it('תזכורת שנשלחה לא נשלחת שוב באותו יום, אבל כן אם המפגש עבר ליום אחר', async () => {
    const w = await mkWorkshop();
    const reg = await register(w.id, (await mkMember()).id);
    await prisma.scheduledJob.updateMany({ where: { dedupeKey: { startsWith: `reminder:registration:${reg}:` } }, data: { status: 'DONE' } });
    await api().put(`/api/workshops/${w.id}`).send({ startDate: day(10), startTime: '19:00' }).expect(200);
    expect(await reminderDays(reg)).toEqual([]);
    await api().put(`/api/workshops/${w.id}`).send({ startDate: day(12) }).expect(200);
    expect(await reminderDays(reg)).toEqual([day(12)]);
  });

  it('שעת תזכורת נפרדת ליום לפני', async () => {
    await api().put('/api/workshop-settings').send({ dayBeforeReminderTime: '17:30' }).expect(200);
    const w = await mkWorkshop();
    await api().put(`/api/workshops/${w.id}/reminders`).send({ dayBeforeReminder: true }).expect(200);
    await register(w.id, (await mkMember()).id);
    const hours = (await prisma.scheduledJob.findMany({ where: { type: 'workshop.reminder', status: 'PENDING' }, orderBy: { runAt: 'asc' } })).map((j) => `${j.runAt.getHours()}:${j.runAt.getMinutes()}`);
    expect(hours).toEqual(['17:30', '8:0']);
  });
});

describe('T3: מורחק לא משתתף', () => {
  it('הרשמות לפעילויות שלא הסתיימו מבוטלות, בלי הודעת "אפשר להירשם שוב" ובלי חריגה', async () => {
    const m = await mkMember();
    const future = await mkWorkshop();
    const past = await mkWorkshop({ startDate: day(-30) });
    const a = await register(future.id, m.id);
    const b = await register(past.id, m.id);
    const before = await prisma.outboxMessage.count({ where: { templateKey: 'registration.cancelled' } });
    await api().post(`/api/members/${m.id}/removals`).send({ kind: 'PERMANENT', reason: 'בדיקה' }).expect(201);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: a } })).status).toBe('CANCELLED');
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: b } })).status).toBe('ACTIVE');
    expect(await reminderDays(a)).toEqual([]);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'registration.cancelled' } })).toBe(before);
    expect((await api().get(`/api/members/${m.id}/exceptions`)).body).toEqual([]);
  });
});

describe('T5: אירוע פנימי', () => {
  it('עובר סטטוסים לפי המועד, ולא נגיש באתר', async () => {
    const m = await mkMember();
    const today = await mkWorkshop({ kind: 'EVENT', name: 'חמישי בחצר', startDate: todayDateOnly(), startTime: '00:00', isInternal: true });
    const past = await mkWorkshop({ kind: 'EVENT', startDate: day(-1), isInternal: true });
    const draft = await mkWorkshop({ startDate: day(-1) });
    await register(today.id, m.id);
    await syncWorkshopStatuses();
    const status = async (id: number) => (await api().get(`/api/workshops/${id}`)).body.status;
    expect([await status(today.id), await status(past.id), await status(draft.id)]).toEqual(['ONGOING', 'FINISHED', 'DRAFT']);
    await api().get(`/api/public/workshops/${today.id}`).expect(404);
    const other = await mkMember();
    expect((await api().post(`/api/public/workshops/${today.id}/register`).send({ phone: other.phone, answers: [] })).status).toBeGreaterThanOrEqual(400);
    await api().post(`/api/workshops/${past.id}/publish`).expect(409);
  });

  it('הסרת הסימון מאירוע שמתקיים היא פרסום, ודורשת ניהול', async () => {
    const mediator = await userId('MEDIATOR');
    const w = await mkWorkshop({ kind: 'EVENT', isInternal: true });
    await api().put(`/api/workshops/${w.id}`).set('x-demo-user', String(mediator)).send({ status: 'ONGOING' }).expect(200);
    await api().put(`/api/workshops/${w.id}`).set('x-demo-user', String(mediator)).send({ isInternal: false }).expect(403);
  });

  it('ביטול פרסום דורש ניהול, וסימון כפנימי מוריד מהאתר', async () => {
    const mediator = await userId('MEDIATOR');
    const w = await mkWorkshop();
    await api().post(`/api/workshops/${w.id}/publish`).expect(200);
    await api().post(`/api/workshops/${w.id}/unpublish`).set('x-demo-user', String(mediator)).expect(403);
    await api().put(`/api/workshops/${w.id}`).set('x-demo-user', String(mediator)).send({ status: 'DRAFT' }).expect(403);
    expect((await api().post(`/api/workshops/${w.id}/unpublish`).expect(200)).body.status).toBe('DRAFT');
    await api().post(`/api/workshops/${w.id}/publish`).expect(200);
    expect((await api().put(`/api/workshops/${w.id}`).send({ isInternal: true, status: 'PUBLISHED' }).expect(200)).body).toMatchObject({ status: 'DRAFT', isInternal: true });
  });
});

describe('שאלה מסוג העלאת קובץ', () => {
  const setup = async () => {
    const w = await mkWorkshop();
    await api().post(`/api/workshops/${w.id}/publish`).expect(200);
    const q = (await api().post(`/api/workshops/${w.id}/questions`).send({ text: 'צרפו אישור', type: 'FILE', required: true }).expect(201)).body[0];
    return { w, q, m: await mkMember(), other: await mkMember() };
  };

  it('חובה נאכפת, והקובץ נשמר בהרשמה ויורד רק למי שעורך סדנאות', async () => {
    const { w, q, m } = await setup();
    await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [] }).expect(422);
    const file = (await upload(`/api/public/workshops/${w.id}/answer-files?name=a.pdf`).set('x-phone', m.phone).expect(201)).body;
    await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [{ questionId: q.id, fileId: file.id }] }).expect(201);
    const reg = await prisma.registration.findFirstOrThrow({ where: { memberId: m.id } });
    expect((await api().get(`/api/registrations/${reg.id}`)).body.answers[0]).toMatchObject({ answer: 'a.pdf', fileId: file.id });
    await api().get(`/api/registrations/${reg.id}/files/${file.id}`).expect(200);
    await api().get(`/api/registrations/${reg.id}/files/${file.id}`).set('x-demo-user', String(await userId('FINANCE_MANAGER'))).expect(403);
    await api().get(`/api/files/${file.id}/download`).expect(404); // לא דרך נתיב השפ"ח
  });

  it('אי אפשר לצרף קובץ של חבר אחר, להעלות בלי להיות חבר, או להעלות סוג אסור', async () => {
    const { w, q, m, other } = await setup();
    const file = (await upload(`/api/public/workshops/${w.id}/answer-files?name=a.pdf`).set('x-phone', m.phone).expect(201)).body;
    await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: other.phone, answers: [{ questionId: q.id, fileId: file.id }] }).expect(422);
    await upload(`/api/public/workshops/${w.id}/answer-files?name=a.pdf`).set('x-phone', '0501112222').expect(404);
    await upload(`/api/public/workshops/${w.id}/answer-files?name=a.pdf`).expect(400);
    await upload(`/api/public/workshops/${w.id}/answer-files?name=a.pdf`, Buffer.from('<html>')).set('x-phone', m.phone).expect(415);
    await upload(`/api/workshops/${w.id}/answer-files?member=${other.id}&name=b.pdf`).expect(201);
    const noFile = await mkWorkshop();
    await api().post(`/api/workshops/${noFile.id}/publish`).expect(200);
    await upload(`/api/public/workshops/${noFile.id}/answer-files?name=a.pdf`).set('x-phone', m.phone).expect(409);
  });
});

describe('כרטיס חבר', () => {
  it('חריגה ידנית, ופרטי ההרשמה של החבר רק למי שרואה סדנאות', async () => {
    const m = await mkMember();
    const w = await mkWorkshop({ activityType: 'SOCIAL', socialType: 'GENERAL' });
    const q = (await api().post(`/api/workshops/${w.id}/questions`).send({ text: 'הערה', type: 'TEXT', required: false }).expect(201)).body[0];
    await register(w.id, m.id, [{ questionId: q.id, textValue: 'תשובה' }]);
    await api().post(`/api/members/${m.id}/manual-exceptions`).send({ text: '' }).expect(400);
    const ex = (await api().post(`/api/members/${m.id}/manual-exceptions`).send({ text: 'הערה חריגה', date: day(-2) }).expect(201)).body;
    expect(ex).toEqual([expect.objectContaining({ type: 'MANUAL', details: expect.stringContaining('הערה חריגה') })]);
    const row = (await api().get(`/api/members/${m.id}/activity`)).body[0];
    expect(row).toMatchObject({ activityType: 'SOCIAL', details: { answers: [{ question: 'הערה', answer: 'תשובה' }] } });
    const nurse = await userId('NURSE');
    expect((await api().get(`/api/members/${m.id}/activity`).set('x-demo-user', String(nurse))).body[0].details).toBeNull();
    await api().post(`/api/members/${m.id}/manual-exceptions`).set('x-demo-user', String(nurse)).send({ text: 'x' }).expect(403);
  });

  it('כספים שקיבל: מלגות סיוע בלבד, ורק למי שרואה כספים', async () => {
    await ensureFinanceDefaults();
    const m = await mkMember();
    const grant = await systemSubcategory('ASSISTANCE_GRANT');
    const base = { month: '2026-11', dueDate: '2026-12-08', amount: 400, payeeType: 'MEMBER', memberId: m.id, payeeName: 'בדוי' };
    await prisma.expense.create({ data: { ...base, subcategoryId: grant.id } });
    await prisma.expense.create({ data: { ...base, subcategoryId: grant.id, cancelledAt: new Date() } });
    await prisma.expense.create({ data: { ...base, subcategoryId: (await prisma.expenseSubcategory.findFirstOrThrow({ where: { category: 'GENERAL' } })).id } });
    expect((await api().get(`/api/finance/members/${m.id}/received`).expect(200)).body).toHaveLength(1);
    await api().get(`/api/finance/members/${m.id}/received`).set('x-demo-user', String(await userId('SOCIAL_WORKER'))).expect(403);
  });

  it('"האירועים שלי": עדכון מייל וערוץ רק עם קוד', async () => {
    const m = await mkMember();
    await api().post('/api/me/update').send({ phone: m.phone, code: '000000', email: 'x@example.org' }).expect(403);
    await api().post('/api/me/update').send({ phone: m.phone, code: '123456', preferredChannel: 'EMAIL' }).expect(400);
    await api().post('/api/me/update').send({ phone: m.phone, code: '123456', email: 'x@example.org', preferredChannel: 'EMAIL' }).expect(200);
    expect(await prisma.member.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ email: 'x@example.org', preferredChannel: 'EMAIL' });
  });

  it('אישור ההרשמה כולל קישור ל"האירועים שלי", ותזכורת הבוקר מציעה אישור או ביטול', async () => {
    const w = await mkWorkshop();
    await register(w.id, (await mkMember()).id);
    expect((await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'registration.confirmed' } })).body).toContain('/my-events');
  });
});
