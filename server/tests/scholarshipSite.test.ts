import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** החיבור של תכנית המלגות לאתר: הגשת מועמדות ובקשת תזכורת להרשמה */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1/scholarships';
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; delete process.env.SITE_API_KEY; await resetDb(); await ensureDefaultTemplates(); n = 0; });

const member = (data: object = {}) => {
  n += 1;
  const digits = `050000${String(n).padStart(4, '0')}`;
  return prisma.member.create({ data: { firstName: `סטודנט${n}`, lastName: 'בדוי', phone: digits, phoneNormalized: digits, joinDate: parseDateOnly('2024-01-01'), ...data } });
};
async function cycle(update: object = {}) {
  const c = (await api().post('/api/scholarships/cycles').send({ name: 'נופל וקם', year: 2027, startDate: '2027-10-12', weekday: 2 }).expect(201)).body;
  if (Object.keys(update).length) await api().put(`/api/scholarships/cycles/${c.id}`).send(update).expect(200);
  return c.id as number;
}
const CONTENT = { shortDescription: 'לימודים תמורת התנדבות', richDescription: '<p>על התכנית</p>' };
const open = () => cycle({ registrationOpen: true, ...CONTENT });
const apply = (cycleId: number, body: object) => api().post(`${SITE}/cycles/${cycleId}/apply`).send(body);
const remind = (phone: string) => api().post(`${SITE}/reminder`).send({ phone });
const main = async () => (await api().get('/api/scholarships').expect(200)).body;

describe('תוכן לאתר', () => {
  it('אי אפשר לפרסם מחזור בלי תיאור קצר ותיאור מעוצב, ואחרי שמילאו אפשר', async () => {
    const id = await cycle();
    const bad = await api().put(`/api/scholarships/cycles/${id}`).send({ registrationOpen: true }).expect(409);
    expect(bad.body.error.code).toBe('CONTENT_MISSING');
    await api().put(`/api/scholarships/cycles/${id}`).send({ shortDescription: 'קצר' }).expect(200);
    await api().put(`/api/scholarships/cycles/${id}`).send({ registrationOpen: true }).expect(409);
    await api().put(`/api/scholarships/cycles/${id}`).send({ richDescription: '<p>מלא</p>', uniqueTrait1: 'ייחודי' }).expect(200);
    await api().put(`/api/scholarships/cycles/${id}`).send({ registrationOpen: true }).expect(200);
    const listed = (await api().get(`${SITE}/cycles`).expect(200)).body.items;
    expect(listed[0]).toMatchObject({ shortDescription: 'קצר', richDescription: '<p>מלא</p>', uniqueTrait1: 'ייחודי' });
  });
});

describe('מחזורים פתוחים להרשמה', () => {
  it('כל המחזורים שפורסמו בארבעת המצבים, בלי טיוטות, ורק שדות שמותר להציג לציבור', async () => {
    const id = await open();
    await cycle(); // טיוטה: לא מוצג
    const NULLS = { registrationOpensAt: null, closedNote: null, applyUntil: null, seats: null, applyNote: null };
    const res = (await api().get(`${SITE}/cycles`).expect(200)).body;
    expect(res.items).toEqual([{ id, name: 'נופל וקם', year: 2027, startDate: '2027-10-12', weekday: 2, status: 'OPEN', ...NULLS, questions: [], subtitle: null, ...CONTENT, audienceNote: null, uniqueTrait1: null, uniqueTrait2: null, editUrl: `/scholarships/${id}` }]);
  });

  it('SOON, RUNNING ו-FINISHED מוצגים עם השדות החדשים, והגשה כשלא OPEN נדחית', async () => {
    const soon = await cycle({ sitePublished: true, ...CONTENT, registrationOpensAt: '2027-09-01', closedNote: 'ההרשמה תיפתח בקרוב', applyUntil: '2027-10-01', seats: 25, applyNote: '## חשוב' });
    const running = await cycle({ sitePublished: true, ...CONTENT, status: 'RUNNING' });
    const done = await cycle({ registrationOpen: true, ...CONTENT, status: 'FINISHED' });
    await cycle(); // טיוטה
    const items = (await api().get(`${SITE}/cycles`).expect(200)).body.items as { id: number; status: string }[];
    expect(items.map((x) => [x.id, x.status])).toEqual([[soon, 'SOON'], [running, 'RUNNING'], [done, 'FINISHED']]);
    expect(items[0]).toMatchObject({ registrationOpensAt: '2027-09-01', closedNote: 'ההרשמה תיפתח בקרוב', applyUntil: '2027-10-01', seats: 25, applyNote: '## חשוב' });
    await member();
    for (const c of [soon, running, done]) expect((await apply(c, { phone: '050-000-0001' }).expect(409)).body.error.code).toBe('REGISTRATION_CLOSED');
    await api().put(`/api/scholarships/cycles/${soon}`).send({ registrationOpen: true }).expect(200);
    expect(((await api().get(`${SITE}/cycles`).expect(200)).body.items as { status: string }[])[0].status).toBe('OPEN');
    await api().put(`/api/scholarships/cycles/${soon}`).send({ sitePublished: false }).expect(200);
    expect(((await api().get(`${SITE}/cycles`).expect(200)).body.items as { id: number }[]).some((x) => x.id === soon)).toBe(false);
  });
});

describe('הגשת מועמדות מהאתר', () => {
  it('חבר שמזוהה בטלפון נכנס לרשימת המועמדים עם התשובות, ומקבל הודעה', async () => {
    const id = await open(); const m = await member();
    const res = (await apply(id, { phone: '050-000-0001', answers: 'לומד משפטים' }).expect(201)).body;
    expect(res).toEqual({ ok: true, message: 'המועמדות שלך התקבלה, נבדוק אותה ידנית, ונודיע לך אם התקבלת.' });
    const c = await prisma.scholarshipCandidate.findFirstOrThrow({ where: { cycleId: id } });
    expect(c).toMatchObject({ memberId: m.id, answers: 'לומד משפטים', status: 'NEW' });
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'scholarship.received' } })).toBe(1);
  });

  it('טלפון שאינו של חבר', async () => {
    const res = await apply(await open(), { phone: '0509999999' }).expect(404);
    expect(res.body.error.code).toBe('NOT_A_MEMBER');
  });

  it('הגשה חוזרת', async () => {
    const id = await open(); const m = await member();
    await apply(id, { phone: m.phone }).expect(201);
    expect((await apply(id, { phone: m.phone }).expect(409)).body.error.code).toBe('ALREADY_APPLIED');
  });

  it('רישום סגור, מחזור שהסתיים או לא קיים', async () => {
    const m = await member();
    expect((await apply(await cycle(), { phone: m.phone }).expect(409)).body.error.code).toBe('REGISTRATION_CLOSED');
    expect((await apply(await cycle({ registrationOpen: true, ...CONTENT, status: 'FINISHED' }), { phone: m.phone }).expect(409)).body.error.code).toBe('REGISTRATION_CLOSED');
    await apply(999999, { phone: m.phone }).expect(404);
    expect(await prisma.scholarshipCandidate.count()).toBe(0);
  });

  it('חבר מורחק נדחה בלי לחשוף את הסיבה', async () => {
    const id = await open(); const m = await member({ status: 'REMOVED_PERMANENT' });
    const res = (await apply(id, { phone: m.phone }).expect(409)).body;
    expect(res.error.code).toBe('BLOCKED');
    expect(res.error.message).not.toMatch(/מורחק|הורחק/);
  });
});

describe('בקשת תזכורת להרשמה', () => {
  it('נשמרת פעם אחת, ומופיעה במסך הראשי עם שם ותאריך', async () => {
    const m = await member();
    expect((await remind(m.phone).expect(201)).body.ok).toBe(true);
    await remind(m.phone).expect(201);
    const { reminderRequests } = await main();
    expect(reminderRequests).toHaveLength(1);
    expect(reminderRequests[0]).toMatchObject({ memberId: m.id, fullName: 'סטודנט1 בדוי' });
    expect(reminderRequests[0].requestedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('רק לחברים, ובלי לחשוף שמישהו מורחק', async () => {
    expect((await remind('0509999999').expect(404)).body.error.code).toBe('NOT_A_MEMBER');
    const m = await member({ status: 'REMOVED_PERMANENT' });
    expect((await remind(m.phone).expect(409)).body.error.code).toBe('BLOCKED');
  });

  it('שליחה לכולם: נשלחת עם הקישור לדף השיווק, והרשימה מתרוקנת', async () => {
    const a = await member(); const b = await member();
    await remind(a.phone).expect(201);
    await remind(b.phone).expect(201);
    const id = await cycle({ registrationOpen: true, ...CONTENT, marketingUrl: 'https://example.org/students' });
    expect((await api().post(`/api/scholarships/cycles/${id}/send-reminders`).expect(200)).body).toEqual({ sent: 2 });
    const msgs = await prisma.outboxMessage.findMany({ where: { templateKey: 'scholarship.reminder' } });
    expect(msgs).toHaveLength(2);
    expect(msgs[0].body).toContain('https://example.org/students');
    expect((await main()).reminderRequests).toEqual([]);
    expect((await api().post(`/api/scholarships/cycles/${id}/send-reminders`).expect(200)).body).toEqual({ sent: 0 });
    // בקשה חדשה אחרי שליחה נספרת שוב, למחזור הבא
    await remind(a.phone).expect(201);
    expect((await main()).reminderRequests).toHaveLength(1);
  });

  it('אי אפשר לשלוח תזכורת לפני שהרישום נפתח', async () => {
    await remind((await member()).phone).expect(201);
    expect((await api().post(`/api/scholarships/cycles/${await cycle()}/send-reminders`).expect(409)).body.error.code).toBe('REGISTRATION_CLOSED');
    expect((await main()).reminderRequests).toHaveLength(1);
  });

  it('מי שהורחק אחרי שביקש לא מקבל', async () => {
    const m = await member();
    await remind(m.phone).expect(201);
    await prisma.member.update({ where: { id: m.id }, data: { status: 'REMOVED_PERMANENT' } });
    expect((await api().post(`/api/scholarships/cycles/${await open()}/send-reminders`).expect(200)).body).toEqual({ sent: 0 });
    expect((await main()).reminderRequests).toEqual([]);
  });
});
