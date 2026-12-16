import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath } from '../src/auth/permissions';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** המסך הראשי: מה ממתין לטיפול של המשתמש, לפי התפקיד הפעיל שלו */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });
let n = 0;

beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  delete process.env.SITE_API_KEY;
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
  n = 0;
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

const member = () => {
  n += 1;
  const digits = `051000${String(n).padStart(4, '0')}`;
  return prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: digits, phoneNormalized: digits, joinDate: parseDateOnly('2024-01-01') } });
};
const seed = async () => {
  const m = await member();
  await prisma.contactMessage.createMany({ data: [{ name: 'א', phone: '0501111111', message: 'שלום' }, { name: 'ב', phone: '0501111112', message: 'שלום' }, { name: 'ג', phone: '0501111113', message: 'שלום', status: 'HANDLED' }] });
  await prisma.candidate.create({ data: { firstName: 'מועמד', lastName: 'בדוי', phone: '0502222222', phoneNormalized: '0502222222' } });
  await prisma.complaint.create({ data: { receivedAt: new Date(), complainantType: 'STAFF', subjectMemberId: m.id, text: 'בדיקה' } });
  for (const type of ['HEALTH', 'SUPPORT'])
    await prisma.serviceRequest.create({ data: { memberId: m.id, type, subject: 'בדיקה', openedAt: new Date(), source: 'MANUAL' } });
  const sub = await prisma.expenseSubcategory.create({ data: { category: 'GENERAL', name: 'בדיקה' } });
  await prisma.expenseOrder.create({ data: { kind: 'GENERAL', ordererName: 'רכז', subcategoryId: sub.id } });
  await prisma.expenseOrder.create({ data: { kind: 'GENERAL', ordererName: 'רכז', subcategoryId: sub.id, status: 'APPROVED' } });
  const cycle = (await api().post('/api/scholarships/cycles').send({ name: 'מחזור', year: 2027 }).expect(201)).body;
  await prisma.scholarshipCandidate.create({ data: { cycleId: cycle.id, memberId: m.id } });
  const past = addDays(todayDateOnly(), -3);
  await prisma.memberRemoval.create({ data: { memberId: m.id, kind: 'TEMPORARY', date: parseDateOnly('2026-01-01'), reason: 'בדיקה', endDate: parseDateOnly(past) } });
  const m2 = await member();
  await prisma.memberRemoval.create({ data: { memberId: m2.id, kind: 'TEMPORARY', date: parseDateOnly('2026-01-01'), reason: 'בדיקה', endDate: parseDateOnly(addDays(todayDateOnly(), 30)) } });
  const m3 = await member();
  await prisma.memberRemoval.create({ data: { memberId: m3.id, kind: 'TEMPORARY', date: parseDateOnly('2026-01-01'), reason: 'בדיקה', endDate: parseDateOnly(past), returnedAt: new Date() } });
};
const get = async (role: string) => {
  process.env.AUTH_DISABLED = '0';
  const res = await api().get('/api/home/pending').set(as(role)).expect(200);
  return Object.fromEntries((res.body.items as { key: string; count: number; to: string }[]).map((i) => [i.key, i]));
};

describe('נתיב המסך הראשי', () => {
  it('פתוח לכל איש צוות מזוהה, והסינון נעשה לפי התפקיד', () => {
    expect(areaOfPath('/home/pending')).toBe('staff');
  });

  it('בלי משתמש מזוהה: 401', async () => {
    process.env.AUTH_DISABLED = '0';
    await api().get('/api/home/pending').expect(401);
  });
});

describe('מה ממתין לטיפול', () => {
  it('מנהל הדגמה רואה הכל, עם ספירה נכונה של מה שחדש בלבד', async () => {
    await seed();
    const items = await get('DEMO_ADMIN');
    expect(Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.count]))).toEqual({
      contacts: 2, intake: 1, complaints: 1, requests: 2, orders: 1, scholarships: 1, removals: 1, inactive: 3,
      'study-candidates': 0, 'study-stale': 0, 'study-registrations': 0, 'study-benefits': 0,
    });
    expect(items.contacts.to).toBe('/contact-messages');
    expect(items.orders.to).toBe('/expense-orders');
  });

  it('עו"סית ראשית: תלונות, פניות והרחקות, בלי כספים ובלי פניות מהאתר. צפייה בלבד לא נחשבת משימה', async () => {
    await seed();
    const items = await get('LEAD_SOCIAL_WORKER');
    expect(Object.keys(items).sort()).toEqual(['complaints', 'inactive', 'removals', 'requests']);
    expect(items.requests.count).toBe(2);
  });

  it('מנהל כללי לא רואה מידע סוציאלי: לא תלונות ולא פניות', async () => {
    await seed();
    const items = await get('GENERAL_MANAGER');
    expect(items.complaints).toBeUndefined();
    expect(items.requests).toBeUndefined();
    expect(items.contacts.count).toBe(2);
    expect(items.orders.count).toBe(1);
  });

  it('אחות: רק פניות בריאות', async () => {
    await seed();
    const items = await get('NURSE');
    expect(Object.keys(items)).toEqual(['requests']);
    expect(items.requests.count).toBe(1);
  });

  it('מנהלת כספים: רק הזמנות הוצאה שממתינות לה', async () => {
    await seed();
    const items = await get('FINANCE_MANAGER');
    expect(Object.keys(items)).toEqual(['orders']);
  });

  it('רכז שרואה הזמנות בלי אישור לא מקבל אותן כמשימה', async () => {
    await seed();
    expect((await get('PROGRAM_COORDINATOR')).orders).toBeUndefined();
  });

  it('רכז תכנית ספציפית לא רואה מלגות', async () => {
    await seed();
    expect((await get('PROGRAM_COORDINATOR')).scholarships).toBeUndefined();
  });
});
