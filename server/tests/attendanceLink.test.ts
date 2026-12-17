import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** קישור נוכחות לנייד: נשלח במייל, פתוח בלי כניסה, שמות בלבד, ורק מיום המפגש */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });

beforeEach(async () => {
  process.env.AUTH_DISABLED = '0';
  process.env.PUBLIC_BASE_URL = 'https://crm.example.test';
  await resetDb();
  await ensureDefaultTemplates();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

const setup = async (offsetDays = 0) => {
  const w = await prisma.workshop.create({ data: { kind: 'WORKSHOP', name: 'סדנה בדויה', format: 'SINGLE', status: 'PUBLISHED' } });
  const s = await prisma.workshopSession.create({ data: { workshopId: w.id, date: parseDateOnly(addDays(todayDateOnly(), offsetDays)), startTime: '18:00', endTime: '20:00' } });
  const m = await prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '0510000001', phoneNormalized: '0510000001', joinDate: parseDateOnly('2024-01-01') } });
  const reg = await prisma.registration.create({ data: { memberId: m.id, workshopId: w.id } });
  return { w, s, reg };
};
const sendLink = async (sessionId: number, body: object = { email: 'staff@example.test' }) =>
  api().post(`/api/sessions/${sessionId}/attendance-link`).set(as('WORKSHOP_MANAGER')).send(body);
const tokenOf = async () => (await prisma.attendanceLink.findFirstOrThrow()).token;

describe('שליחת הקישור', () => {
  it('נשלח למייל שהוזן, ובתיבת היוצאות יש קישור לדף', async () => {
    const { s } = await setup();
    const r = await sendLink(s.id);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ sentTo: 'staff@example.test' });
    const msg = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'attendance.link' } });
    expect(msg).toMatchObject({ channel: 'EMAIL', toAddress: 'staff@example.test' });
    expect(msg.body).toContain(`https://crm.example.test/attendance/${await tokenOf()}`);
  });

  it('בלי מייל שהוזן: משתמש במייל של המשתמש, ואם אין לו מייל נדרש להזין', async () => {
    const { s } = await setup();
    expect((await sendLink(s.id, {})).body.error.code).toBe('NO_EMAIL');
    await prisma.appUser.update({ where: { id: Number(ids.WORKSHOP_MANAGER) }, data: { email: 'me@example.test' } });
    expect((await sendLink(s.id, {})).body).toEqual({ sentTo: 'me@example.test' });
    expect((await sendLink(s.id, { email: 'לא-מייל' })).status).toBe(400);
  });

  it('מי שאין לו הרשאה לסדנאות לא שולח', async () => {
    const { s } = await setup();
    expect((await api().post(`/api/sessions/${s.id}/attendance-link`).set(as('FINANCE_MANAGER')).send({ email: 'a@example.test' })).status).toBe(403);
  });
});

describe('הדף הציבורי', () => {
  it('מציג שמות בלי טלפונים, ומסמך נוכחות בלי כניסה', async () => {
    const { s, reg } = await setup();
    await sendLink(s.id);
    const token = await tokenOf();
    const info = await api().get(`/api/public/attendance/${token}`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ workshopName: 'סדנה בדויה', sessionNumber: 1, started: true, rows: [{ registrationId: reg.id, name: 'דנה בדויה', status: 'UNMARKED' }] });
    expect(JSON.stringify(info.body)).not.toContain('0510000001');
    const marked = await api().put(`/api/public/attendance/${token}`).send({ registrationId: reg.id, status: 'PRESENT' });
    expect(marked.body.summary.present).toBe(1);
    expect((await prisma.attendance.findFirstOrThrow()).status).toBe('PRESENT');
    const cleared = await api().put(`/api/public/attendance/${token}`).send({ registrationId: reg.id, status: null });
    expect(cleared.body.summary.unmarked).toBe(1);
  });

  it('"לא הגיעו" לכל מי שלא סומן', async () => {
    const { s } = await setup();
    await sendLink(s.id);
    const r = await api().post(`/api/public/attendance/${await tokenOf()}/mark-absent`);
    expect(r.body.summary).toMatchObject({ absent: 1, unmarked: 0 });
  });

  it('לפני יום המפגש רואים אבל לא מסמנים', async () => {
    const { s, reg } = await setup(3);
    await sendLink(s.id);
    const token = await tokenOf();
    expect((await api().get(`/api/public/attendance/${token}`)).body.started).toBe(false);
    expect((await api().put(`/api/public/attendance/${token}`).send({ registrationId: reg.id, status: 'PRESENT' })).body.error.code).toBe('SESSION_NOT_STARTED');
  });

  it('קישור שפג, או שלא קיים, נדחה', async () => {
    const { s } = await setup();
    await sendLink(s.id);
    const token = await tokenOf();
    await prisma.attendanceLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await api().get(`/api/public/attendance/${token}`)).status).toBe(410);
    expect((await api().get('/api/public/attendance/nope')).status).toBe(404);
  });

  it('הרשמה של מישהו מסדנה אחרת לא ניתנת לסימון בקישור', async () => {
    const a = await setup();
    const b = await setup();
    await sendLink(a.s.id);
    const r = await api().put(`/api/public/attendance/${await tokenOf()}`).send({ registrationId: b.reg.id, status: 'PRESENT' });
    expect(r.status).toBe(400);
  });
});
