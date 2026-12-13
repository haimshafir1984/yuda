import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { resetDb } from './helpers';

/** שינויי האפיון בניהול חברים: חזרה מהרחקה, חבר מרחוק, חבר לא פעיל, ורשימות בחירה */
const app = createApp();
const api = () => request(app);
let n = 0;

beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
  n = 0;
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

const member = (over: Record<string, unknown> = {}) => {
  n += 1;
  const digits = `051000${String(n).padStart(4, '0')}`;
  return prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: digits, phoneNormalized: digits, joinDate: parseDateOnly('2024-01-01'), ...over } });
};
const workshop = async () => {
  const w = await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: 'סדנה', format: 'SINGLE', startDate: addDays(todayDateOnly(), 10), startTime: '10:00', endTime: '12:00' });
  await api().post(`/api/workshops/${w.body.id}/publish`);
  return w.body as { id: number };
};
const temporary = async (memberId: number, endInDays: number, kind = 'TEMPORARY') => {
  const res = await api().post(`/api/members/${memberId}/removals`).send({
    kind, reason: 'בדיקה', condition: kind === 'CONDITIONAL' ? 'פגישה' : undefined,
    date: addDays(todayDateOnly(), -30), endDate: addDays(todayDateOnly(), endInDays),
  });
  expect(res.status).toBe(201);
  return res.body[0].id as number;
};
const RETURN = { contactedPerson: 'רכזת', contactMethod: 'טלפון', contactDate: todayDateOnly(), contactContent: 'ביקש לחזור', conditions: 'שיחה עם הצוות' };

describe('חזרה מהרחקה', () => {
  it('הרחקה על תנאי דורשת גם תאריך סיום', async () => {
    const m = await member();
    const res = await api().post(`/api/members/${m.id}/removals`).send({ kind: 'CONDITIONAL', reason: 'x', condition: 'פגישה' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields.endDate).toBeTruthy();
  });

  it('אפשרית רק מתאריך הסיום', async () => {
    const m = await member();
    const id = await temporary(m.id, 5);
    const res = await api().post(`/api/members/${m.id}/removals/${id}/return`).send(RETURN);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TOO_EARLY');
  });

  it('ביום הסיום אפשר, ופרטי הפנייה נשמרים', async () => {
    const m = await member();
    const id = await temporary(m.id, 0, 'CONDITIONAL');
    const res = await api().post(`/api/members/${m.id}/removals/${id}/return`).send(RETURN);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ contactedPerson: 'רכזת', contactMethod: 'טלפון', contactDate: todayDateOnly(), contactContent: 'ביקש לחזור', returnConditions: 'שיחה עם הצוות', active: false });
    expect((await api().get(`/api/members/${m.id}`)).body.status).toBe('ACTIVE');
  });

  it('חובה לתעד את פניית החבר', async () => {
    const m = await member();
    const id = await temporary(m.id, -1);
    const res = await api().post(`/api/members/${m.id}/removals/${id}/return`).send({});
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fields).sort()).toEqual(['contactContent', 'contactDate', 'contactMethod', 'contactedPerson']);
  });

  it('הרחקה לצמיתות: אין ביטול', async () => {
    const m = await member();
    const rm = await api().post(`/api/members/${m.id}/removals`).send({ kind: 'PERMANENT', reason: 'x' }).expect(201);
    const res = await api().post(`/api/members/${m.id}/removals/${rm.body[0].id}/return`).send(RETURN);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PERMANENT_REMOVAL');
  });
});

describe('חבר לא פעיל וחבר מרחוק', () => {
  it('העברה ידנית לשני הסטטוסים, עם סיבה', async () => {
    const m = await member();
    const off = await api().patch(`/api/members/${m.id}/status`).send({ status: 'INACTIVE', reason: 'עבר עיר' }).expect(200);
    expect(off.body).toMatchObject({ status: 'INACTIVE', inactiveReason: 'עבר עיר' });
    expect((await api().patch(`/api/members/${m.id}/status`).send({ status: 'REMOTE' }).expect(200)).body.status).toBe('REMOTE');
    const back = await api().patch(`/api/members/${m.id}/status`).send({ status: 'ACTIVE' }).expect(200);
    expect(back.body).toMatchObject({ status: 'ACTIVE', inactiveReason: null });
    await api().patch(`/api/members/${m.id}/status`).send({ status: 'REMOTE' });
    expect((await api().get('/api/members?status=REMOTE')).body.total).toBe(1);
  });

  it.each([['INACTIVE', 'MEMBER_INACTIVE', 'חבר לא פעיל'], ['REMOTE', 'MEMBER_REMOTE', 'חבר מרחוק']])('%s לא יכול להירשם, ומקבל הודעה מתאימה', async (status, code, text) => {
    const w = await workshop();
    const m = await member({ status });
    const res = await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.message).toContain(text);
  });

  it('באתר ובדף הציבורי: אותו קוד חסימה שהאתר כבר מכיר, עם ההודעה המתאימה', async () => {
    const w = await workshop();
    const m = await member({ status: 'REMOTE' });
    const res = await api().post(`/api/public/workshops/${w.id}/check`).send({ phone: m.phone });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BLOCKED');
    expect(res.body.error.message).toContain('חבר מרחוק');
  });

  it('דוח לא פעילים: מי שהגיע לסעודת שבת אינו לא פעיל, ומי שאושר כפעיל יוצא מהדוח לשנה', async () => {
    const quiet = await member();
    const shabbat = await member();
    const meal = await prisma.shabbatMeal.create({ data: { date: parseDateOnly(addDays(todayDateOnly(), -30)), status: 'HELD' } });
    await prisma.shabbatInvitation.create({ data: { mealId: meal.id, memberId: shabbat.id, token: 'token-1', expiresAt: new Date(), status: 'CONFIRMED', attended: true } });
    const report = async () => ((await api().get('/api/members/reports/inactive').expect(200)).body as { id: number }[]).map((x) => x.id);
    expect(await report()).toEqual([quiet.id]);
    await api().post(`/api/members/${quiet.id}/activity-confirmed`).expect(200);
    expect(await report()).toEqual([]);
    await prisma.member.update({ where: { id: quiet.id }, data: { activityConfirmedAt: parseDateOnly(addDays(todayDateOnly(), -400)) } });
    expect(await report()).toEqual([quiet.id]);
  });

  it('המסך הראשי מציג למי שעורך חברים את מי שממתין לבדיקה', async () => {
    await ensureDefaultUsers();
    const admin = await prisma.appUser.findFirstOrThrow({ where: { role: 'DEMO_ADMIN' } });
    await member();
    process.env.AUTH_DISABLED = '0';
    const res = await api().get('/api/home/pending').set('x-demo-user', String(admin.id)).expect(200);
    expect(res.body.items.find((i: { key: string }) => i.key === 'inactive')).toMatchObject({ count: 1, to: '/members?report=inactive' });
  });
});

describe('רשימות בחירת חברים', () => {
  it('ברשימת בחירה להשתתפות מופיעים רק חברים פעילים; בחיפוש רגיל כולם', async () => {
    const active = await member();
    for (const status of ['INACTIVE', 'REMOTE', 'REMOVED_TEMP', 'REMOVED_CONDITIONAL', 'REMOVED_PERMANENT']) await member({ status });
    const picker = await api().get('/api/members?selectable=true').expect(200);
    expect(picker.body.items.map((x: { id: number }) => x.id)).toEqual([active.id]);
    expect((await api().get('/api/members')).body.total).toBe(6);
  });

  it('רשימת הפנייה לערב הורים: בלי לא פעילים ובלי חברים מרחוק', async () => {
    const active = await member();
    await member({ status: 'INACTIVE' });
    await member({ status: 'REMOTE' });
    const res = await api().get('/api/family').expect(200);
    expect(res.body.members.map((x: { id: number }) => x.id)).toEqual([active.id]);
  });
});
