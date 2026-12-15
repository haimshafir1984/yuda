import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { openForReport } from '../src/services/expenseOrderService';
import { dayOfNextMonth, expenseStatus, lastDayOfNextMonth, monthOf } from '../src/services/expenseService';
import { ensureFinanceDefaults } from '../src/services/financeDefaults';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
const PDF = Buffer.from('%PDF-1.4\n%test file\n');
let dir = '';
const users: Record<string, string> = {};
let bodyId = 0;
let vendorId = 0;
let memberId = 0;

type Method = 'get' | 'post' | 'put' | 'delete';
const as = (role: string, method: Method, url: string, body?: object) => {
  const r = api()[method](url).set('x-demo-user', users[role]);
  return body ? r.send(body) : r;
};
const upload = (role: string, url: string) => api().post(url).set('x-demo-user', users[role]).set('Content-Type', 'application/octet-stream').send(PDF);
const sub = async (category: string, name?: string) => (await prisma.expenseSubcategory.findFirstOrThrow({ where: { category, ...(name ? { name } : {}) }, orderBy: { id: 'asc' } })).id;

const mkWorkshop = async (days: number[], coordinatorRole?: string) =>
  prisma.workshop.create({
    data: {
      kind: 'WORKSHOP', name: `סדנה ${Math.random()}`, format: days.length > 1 ? 'MULTI' : 'SINGLE', status: 'PUBLISHED',
      coordinatorId: coordinatorRole ? Number(users[coordinatorRole]) : null,
      sessions: { create: days.map((d) => ({ date: new Date(`${addDays(todayDateOnly(), d)}T00:00:00.000Z`) })) },
    },
    include: { sessions: { orderBy: { date: 'asc' } } },
  });

const expense = async (over: Record<string, unknown> = {}) => ({
  subcategoryId: await sub('GENERAL', 'שכירות'), amount: 1000, month: monthOf(todayDateOnly()), dueDate: todayDateOnly(), payeeType: 'VENDOR', vendorId, ...over,
});

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-finance-'));
  process.env.UPLOADS_DIR = dir;
});
beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  await resetDb();
  await ensureDefaultUsers();
  await ensureDefaultTemplates();
  await ensureFinanceDefaults();
  for (const u of await prisma.appUser.findMany({ orderBy: { id: 'desc' } })) users[u.role] = String(u.id);
  bodyId = (await prisma.financialBody.findFirstOrThrow()).id;
  vendorId = (await prisma.vendor.create({ data: { name: 'ספק בדוי', kind: 'REGULAR' } })).id;
  memberId = (await prisma.member.create({ data: { firstName: 'חבר', lastName: 'בדוי', phone: '050-9990001', phoneNormalized: '0509990001', gender: 'MALE', joinDate: new Date() } })).id;
  process.env.AUTH_DISABLED = '0';
});
afterAll(async () => {
  process.env.AUTH_DISABLED = '1';
  fs.rmSync(dir, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('חישובי תאריכים וסטטוסים', () => {
  const line = { cancelledAt: null, paidDate: null, dueDate: '2026-05-18', payeeType: 'VENDOR', therapistReportId: null, method: null };

  it('שרשרת הסטטוסים לפי תאריך, חשבונית וסימון ידני', () => {
    expect(expenseStatus(line, false, '2026-04-30')).toBe('FUTURE');
    expect(expenseStatus(line, false, '2026-05-01')).toBe('AWAITING_PAYMENT');
    expect(expenseStatus(line, false, '2026-05-10')).toBe('INVOICE_PROBLEM');
    // בלי חשבונית לא עוברים ל"ממתינה לאישור" גם אחרי שהתאריך עבר
    expect(expenseStatus(line, false, '2026-07-01')).toBe('INVOICE_PROBLEM');
    expect(expenseStatus(line, true, '2026-05-17')).toBe('AWAITING_PAYMENT');
    expect(expenseStatus(line, true, '2026-05-18')).toBe('AWAITING_CONFIRM');
    expect(expenseStatus({ ...line, paidDate: '2026-05-18' }, false, '2026-05-19')).toBe('PAID');
    expect(expenseStatus({ ...line, cancelledAt: new Date() }, false, '2026-05-19')).toBe('CANCELLED');
  });

  it('בלי בדיקת חשבונית: תשלום לחבר, שכר מטפל וברטר', () => {
    for (const over of [{ payeeType: 'MEMBER' }, { therapistReportId: 3 }, { method: 'BARTER' }]) expect(expenseStatus({ ...line, ...over }, false, '2026-05-20')).toBe('AWAITING_CONFIRM');
  });

  it('מועדי תשלום, כולל מעבר שנה', () => {
    expect(dayOfNextMonth('2026-12-31', 18)).toBe('2027-01-18');
    expect(lastDayOfNextMonth('2026-01-31')).toBe('2026-02-28');
  });

  it('פעילות פתוחה לדיווח עד ה-5 לחודש שאחריה', () => {
    expect(openForReport([], '2026-05-20')).toBe(true);
    expect(openForReport(['2026-06-01'], '2026-05-20')).toBe(true);
    expect(openForReport(['2026-05-02'], '2026-05-20')).toBe(true);
    expect(openForReport(['2026-04-30'], '2026-05-05')).toBe(true);
    expect(openForReport(['2026-04-30'], '2026-05-06')).toBe(false);
    expect(openForReport(['2026-03-31'], '2026-05-01')).toBe(false);
    expect(openForReport(['2026-12-15'], '2027-01-03')).toBe(true);
  });
});

describe('שורות הוצאה', () => {
  it('שיוכים לפי קטגוריה', async () => {
    const activity = await sub('ACTIVITY');
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: activity })).expect(400);
    const w = await mkWorkshop([3]);
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ workshopId: w.id })).expect(400); // הוצאה כללית בלי פעילות
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: activity, workshopId: w.id })).expect(201);
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: await sub('ASSISTANCE') })).expect(400);
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: await sub('TREATMENT') })).expect(400);
    const other = await mkWorkshop([4]);
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: activity, workshopId: w.id, sessionId: other.sessions[0].id })).expect(400);
  });

  it('סימון כשולם דורש סכום, אופן וגוף. פעם אחת בלבד, ואפשר לתקן', async () => {
    const e = (await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ amount: null })).expect(201)).body;
    const pay = { paidDate: todayDateOnly(), method: 'CHECK', bodyId };
    expect((await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/pay`, pay).expect(409)).body.error.code).toBe('NO_AMOUNT');
    await as('FINANCE_MANAGER', 'put', `/api/finance/expenses/${e.id}`, await expense({ amount: 500 })).expect(200);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/pay`, { paidDate: todayDateOnly(), method: 'CHECK' }).expect(400);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/pay`, { ...pay, paidDate: addDays(todayDateOnly(), 1) }).expect(400);
    expect((await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/pay`, pay).expect(200)).body.status).toBe('PAID');
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/pay`, pay).expect(409);
    await as('FINANCE_MANAGER', 'put', `/api/finance/expenses/${e.id}`, await expense()).expect(409);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/cancel`, { reason: 'x' }).expect(409);
    expect((await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/unpay`).expect(200)).body.paidDate).toBeNull();
  });

  it('ביטול שומר את השורה ולא סופר אותה, וחשבונית מוציאה מ"בעיית חשבונית"', async () => {
    const past = addDays(todayDateOnly(), -40);
    const e = (await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ dueDate: past, month: monthOf(past) })).expect(201)).body;
    expect(e.status).toBe('INVOICE_PROBLEM');
    expect((await as('FINANCE_MANAGER', 'get', '/api/finance/todo')).body.invoiceProblems).toHaveLength(1);
    const withFile = (await upload('FINANCE_MANAGER', `/api/finance/expenses/${e.id}/files?name=inv.pdf`).expect(201)).body;
    expect(withFile.status).toBe('AWAITING_CONFIRM');
    await as('FINANCE_MANAGER', 'get', `/api/finance/files/${withFile.files[0].id}/download`).expect(200);
    await as('SOCIAL_WORKER', 'get', `/api/files/${withFile.files[0].id}/download`).expect(404);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${e.id}/cancel`, { reason: 'הוזנה פעמיים' }).expect(200);
    const list = (await as('FINANCE_MANAGER', 'get', '/api/finance/expenses')).body;
    expect(list).toMatchObject({ items: [], total: 0 });
    expect((await as('FINANCE_MANAGER', 'get', '/api/finance/expenses?status=CANCELLED')).body.items).toHaveLength(1);
  });

  it('תת קטגוריה עם שורות לא נמחקת, ותת קטגוריה של המערכת לא נמחקת ולא מכובה', async () => {
    const rent = await sub('GENERAL', 'שכירות');
    await as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense()).expect(201);
    await as('FINANCE_MANAGER', 'delete', `/api/finance/subcategories/${rent}`).expect(409);
    await as('FINANCE_MANAGER', 'delete', `/api/finance/subcategories/${await sub('GENERAL', 'גז')}`).expect(200);
    const fee = await sub('TREATMENT');
    await as('FINANCE_MANAGER', 'delete', `/api/finance/subcategories/${fee}`).expect(409);
    await as('FINANCE_MANAGER', 'put', `/api/finance/subcategories/${fee}`, { name: 'שכר מטפל', active: false }).expect(409);
  });

  it('ברירות המחדל לא חוזרות אחרי מחיקה או שינוי שם, והרצה חוזרת לא משכפלת', async () => {
    await prisma.expenseSubcategory.deleteMany({ where: { name: 'גז' } });
    const before = await prisma.expenseSubcategory.count();
    await ensureFinanceDefaults();
    expect(await prisma.expenseSubcategory.count()).toBe(before);
    expect(await prisma.financialBody.count()).toBe(2);
  });

  it('הוצאה קבועה: שורה אחת לחודש, ממתינה לאישור, ושורה שבוטלה לא נוצרת שוב', async () => {
    const year = Number(todayDateOnly().slice(0, 4)) + 1;
    await as('FINANCE_MANAGER', 'post', '/api/finance/recurring', { subcategoryId: await sub('GENERAL', 'מים'), payeeName: 'תאגיד מים', everyMonths: 2, startMonth: `${year}-01`, amount: null }).expect(201);
    expect((await as('FINANCE_MANAGER', 'post', '/api/finance/recurring-generate', { year }).expect(200)).body.created).toBe(6);
    const first = await prisma.expense.findFirstOrThrow({ where: { month: `${year}-01` } });
    expect(first).toMatchObject({ amount: null, needsReview: true });
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${first.id}/cancel`, { reason: 'לא הגיעה חשבונית' }).expect(200);
    expect((await as('FINANCE_MANAGER', 'post', '/api/finance/recurring-generate', { year })).body.created).toBe(0);
  });
});

describe('הזמנת הוצאות', () => {
  const vendorOrder = async (workshopId: number, lines: object[], over: object = {}) => ({
    kind: 'VENDOR_ACTIVITY', subcategoryId: await sub('ACTIVITY'), workshopId, lines, vendorId, arrangement: 'VENDOR_WILL_SEND', arrangementEmail: 'v@example.com', ...over,
  });

  it('תשלום לספק בפעילות עם כמה מפגשים: שורה לכל מפגש, ומועד 18 בחודש שאחרי', async () => {
    const w = await mkWorkshop([5, 40]);
    await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', await vendorOrder(w.id, [{ amount: 300 }])).expect(400);
    const o = (await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', await vendorOrder(w.id, w.sessions.map((s) => ({ sessionId: s.id, amount: 300 })))).expect(201)).body;
    expect(o).toMatchObject({ status: 'PENDING', total: 600 });
    expect(await prisma.expense.count()).toBe(0);
    await as('WORKSHOP_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(403);
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, {}).expect(400);
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(200);
    const rows = await prisma.expense.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map((r) => r.dueDate)).toEqual(w.sessions.map((s) => dayOfNextMonth(s.date.toISOString().slice(0, 10), 18)));
    expect(rows.map((r) => r.month)).toEqual(w.sessions.map((s) => s.date.toISOString().slice(0, 7)));
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(409);
    expect(await prisma.expense.count()).toBe(2);
  });

  it('ספק חדש: חובה לפתוח לו כרטיס ולבחור אותו לפני האישור', async () => {
    const o = (await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', {
      kind: 'GENERAL', subcategoryId: await sub('GENERAL', 'גינון'), lines: [{ amount: 200 }], newVendor: { name: 'גנן חדש', phone: '050' }, arrangement: 'VENDOR_WILL_SEND', arrangementEmail: 'g@example.com',
    }).expect(201)).body;
    const refused = await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(400);
    expect(refused.body.error.details.fields.vendorId).toBeTruthy();
    expect(await prisma.vendor.count()).toBe(1);
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId, vendorId }).expect(200);
  });

  it('החזר הוצאות: חשבונית ו"מי אישר" חובה, ואי אפשר לצרף קובץ של משתמש אחר', async () => {
    const body = { kind: 'REIMBURSEMENT', subcategoryId: await sub('GENERAL', 'ציוד משרדי'), lines: [{ amount: 80 }], businessName: 'חנות', details: 'דפים', approvedBy: 'מנהל' };
    await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', body).expect(400);
    const others = (await upload('IDENTITY_COORDINATOR', '/api/expense-orders/uploads?name=a.pdf').expect(201)).body.id;
    await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', { ...body, fileIds: [others] }).expect(400);
    expect(await prisma.expenseOrder.count()).toBe(0);
    const mine = (await upload('WORKSHOP_MANAGER', '/api/expense-orders/uploads?name=a.pdf').expect(201)).body.id;
    const o = (await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', { ...body, fileIds: [mine] }).expect(201)).body;
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(200);
    const line = (await as('FINANCE_MANAGER', 'get', '/api/finance/expenses')).body.items[0];
    expect(line).toMatchObject({ payeeType: 'STAFF', method: 'CHECK', dueDate: lastDayOfNextMonth(todayDateOnly()), files: [{ id: mine }] });
  });

  it('מלגה תמורת התנדבות: כפולות של 200, ונספרת פעם אחת עם תחום ההתנדבות', async () => {
    const area = await sub('GENERAL', 'גינון');
    const body = { kind: 'VOLUNTEER_GRANT', subcategoryId: area, memberId, details: 'עזרה בגינה' };
    for (const amount of [100, 300, 3800]) await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', { ...body, lines: [{ amount }] }).expect(400);
    const o = (await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', { ...body, lines: [{ amount: 400 }] }).expect(201)).body;
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(200);
    const list = (await as('FINANCE_MANAGER', 'get', '/api/finance/expenses')).body;
    expect(list.total).toBe(400);
    expect(list.items).toMatchObject([{ category: 'ASSISTANCE', volunteerAreaName: 'גינון', payeeType: 'MEMBER', memberName: 'חבר בדוי' }]);
  });

  it('מלגת סיוע: למנהל הכללי בלבד, ובפריסה לחודשים שורה לכל חודש', async () => {
    const body = { kind: 'ASSISTANCE', memberId, details: 'סיוע', lines: [{ amount: 500 }], months: 3, firstMonth: '2027-11' };
    for (const role of ['FINANCE_MANAGER', 'WORKSHOP_MANAGER']) await as(role, 'post', '/api/expense-orders', body).expect(403);
    expect((await as('FINANCE_MANAGER', 'get', '/api/expense-orders/meta')).body.kinds).not.toHaveProperty('ASSISTANCE');
    const o = (await as('GENERAL_MANAGER', 'post', '/api/expense-orders', body).expect(201)).body;
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/approve`, { bodyId }).expect(200);
    expect((await prisma.expense.findMany({ orderBy: { id: 'asc' } })).map((r) => r.dueDate)).toEqual(['2027-11-08', '2027-12-08', '2028-01-08']);
  });

  it('דחייה: חובה סיבה, נשלחת הודעה, והמזמין רואה אותה', async () => {
    const o = (await as('WORKSHOP_MANAGER', 'post', '/api/expense-orders', await vendorOrder((await mkWorkshop([3])).id, [{ amount: 100 }])).expect(201)).body;
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/reject`, { reason: ' ' }).expect(400);
    await as('FINANCE_MANAGER', 'post', `/api/finance/orders/${o.id}/reject`, { reason: 'חורג מהתקציב' }).expect(200);
    expect((await as('WORKSHOP_MANAGER', 'get', '/api/expense-orders')).body).toMatchObject([{ status: 'REJECTED', rejectReason: 'חורג מהתקציב', paid: false }]);
    expect((await as('IDENTITY_COORDINATOR', 'get', '/api/expense-orders')).body).toEqual([]);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'finance.order.rejected' } })).toBe(1);
  });

  it('רכז פעילות ספציפית: רק הפעילות שלו, בהזמנה ובצפייה בהוצאות', async () => {
    const mine = await mkWorkshop([3], 'PROGRAM_COORDINATOR');
    const other = await mkWorkshop([3]);
    const meta = (await as('PROGRAM_COORDINATOR', 'get', '/api/expense-orders/meta').expect(200)).body;
    expect(meta.activities.map((a: { id: number }) => a.id)).toEqual([mine.id]);
    await as('PROGRAM_COORDINATOR', 'post', '/api/expense-orders', await vendorOrder(other.id, [{ amount: 100 }])).expect(400);
    await as('PROGRAM_COORDINATOR', 'post', '/api/expense-orders', { kind: 'GENERAL', subcategoryId: await sub('GENERAL'), lines: [{ amount: 1 }], vendorId, arrangement: 'VENDOR_WILL_SEND', arrangementEmail: 'a@example.com' }).expect(403);
    await as('PROGRAM_COORDINATOR', 'post', '/api/expense-orders', await vendorOrder(mine.id, [{ amount: 100 }])).expect(201);
    await as('PROGRAM_COORDINATOR', 'get', `/api/workshops/${mine.id}/expenses`).expect(200);
    await as('PROGRAM_COORDINATOR', 'get', `/api/workshops/${other.id}/expenses`).expect(403);
    await as('WORKSHOP_MANAGER', 'get', `/api/workshops/${other.id}/expenses`).expect(403);
    await as('FINANCE_MANAGER', 'get', `/api/workshops/${other.id}/expenses`).expect(200);
  });

  it('מרצים מרשימת הספקים: רק מנהלי כספים קובעים', async () => {
    const w = await mkWorkshop([3]);
    const body = { facilitators: [{ vendorId, sessionRate: 450 }] };
    await as('WORKSHOP_MANAGER', 'put', `/api/finance/workshops/${w.id}/facilitators`, body).expect(403);
    expect((await as('FINANCE_MANAGER', 'put', `/api/finance/workshops/${w.id}/facilitators`, body).expect(200)).body.facilitators).toMatchObject([{ vendorName: 'ספק בדוי', sessionRate: 450 }]);
    await as('FINANCE_MANAGER', 'put', `/api/finance/workshops/${w.id}/facilitators`, { facilitators: [{ vendorId }, { vendorId }] }).expect(400);
  });
});

describe('כספים: הרשאות', () => {
  it('רק מנהל כללי ומנהלת כספים נכנסים לאזור הכספים', async () => {
    for (const role of ['LEAD_SOCIAL_WORKER', 'SOCIAL_WORKER', 'NURSE', 'MEDIATOR', 'IDENTITY_COORDINATOR', 'WORKSHOP_MANAGER', 'PROGRAM_COORDINATOR', 'INTAKE_COORDINATOR']) {
      for (const url of ['/api/finance/expenses', '/api/finance/todo', '/api/finance/meta', '/api/finance/orders', `/api/finance/vendors/${vendorId}/expenses`]) await as(role, 'get', url).expect(403);
    }
    for (const role of ['SOCIAL_WORKER', 'NURSE', 'MEDIATOR', 'INTAKE_COORDINATOR']) await as(role, 'get', '/api/expense-orders/meta').expect(403);
  });

  it('שורת שכר מטפל נוצרת מאישור הדוח, ושם המטופל מוסתר ממי שלא רואה שפ"ח', async () => {
    const therapist = await prisma.therapist.create({ data: { fullName: 'מטפלת בדויה', type: 'PRIVATE', pricePerSession: 300 } });
    const t = await prisma.psychologicalTreatment.create({ data: { memberId, track: 'PRIVATE', status: 'ACTIVE', approvedSessions: 20, currentTherapistId: therapist.id, sessionCost: 300, startDate: new Date() } });
    const report = await prisma.treatmentMonthlyReport.create({ data: { treatmentId: t.id, therapistId: therapist.id, year: 2026, month: 10, sessionsHeld: 3, paidCancellations: 1, ratePerSession: 300, copayPerSession: 50, status: 'PENDING' } });
    await as('LEAD_SOCIAL_WORKER', 'post', `/api/treatment-reports/${report.id}/approve`).expect(200);

    const line = await prisma.expense.findFirstOrThrow();
    expect(line).toMatchObject({ amount: 1200, month: '2026-10', payeeName: 'מטפלת בדויה', therapistReportId: report.id, treatmentId: t.id });
    for (const role of ['FINANCE_MANAGER', 'GENERAL_MANAGER']) {
      for (const url of ['/api/finance/expenses', `/api/finance/vendors/${line.vendorId}/expenses`, '/api/finance/todo']) {
        const res = await as(role, 'get', url).expect(200);
        expect(JSON.stringify(res.body)).not.toContain('חבר בדוי');
      }
      const item = (await as(role, 'get', '/api/finance/expenses')).body.items[0];
      expect(item).toMatchObject({ memberId: null, memberName: null, treatmentId: null, payeeName: 'מטפלת בדויה' });
    }
    expect((await as('DEMO_ADMIN', 'get', '/api/finance/expenses')).body.items[0]).toMatchObject({ memberName: 'חבר בדוי', treatmentId: t.id });
    // חיפוש לפי שם לא מגלה שורה טיפולית
    expect((await as('FINANCE_MANAGER', 'get', `/api/finance/expenses?q=${encodeURIComponent('חבר בדוי')}`)).body.items).toEqual([]);

    // הסכום והשיוכים באים מהדוח, ולא משנים אותם או מבטלים
    await as('FINANCE_MANAGER', 'put', `/api/finance/expenses/${line.id}`, { dueDate: '2027-01-10', amount: 1 }).expect(200);
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: line.id } })).amount).toBe(1200);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${line.id}/cancel`, { reason: 'x' }).expect(409);
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${line.id}/pay`, { paidDate: todayDateOnly(), method: 'TRANSFER', bodyId }).expect(200);
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: report.id } })).therapistPaymentStatus).toBe('PAID');
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${line.id}/unpay`).expect(409);
  });
});

describe('הוצאות של מחזור בתכנית מלגות', () => {
  const mkCycle = async () => {
    const c = await prisma.scholarshipCycle.create({ data: { name: 'נופל וקם', year: 2027 } });
    const day = await prisma.scholarshipSession.create({ data: { cycleId: c.id, kind: 'BONDING', name: 'יום גיבוש אביב', date: addDays(todayDateOnly(), 5) } });
    const study = await prisma.scholarshipSession.create({ data: { cycleId: c.id, kind: 'STUDY', date: addDays(todayDateOnly(), 6) } });
    return { c, day, study };
  };
  const post = async (over: Record<string, unknown>, code: number) => as('FINANCE_MANAGER', 'post', '/api/finance/expenses', await expense({ subcategoryId: await sub('ACTIVITY'), ...over })).expect(code);

  it('הוצאה משויכת למחזור בלי פעילות, ונסכמת לפי יום גיבוש, כיבוד ושונות', async () => {
    const { c, day } = await mkCycle();
    await post({ cycleId: c.id, cycleKind: 'COHESION', cycleSessionId: day.id, amount: 700 }, 201);
    await post({ cycleId: c.id, cycleKind: 'REFRESHMENTS', amount: 120 }, 201);
    await post({ cycleId: c.id, cycleKind: 'MISC', amount: 80.5 }, 201);
    const d = (await as('FINANCE_MANAGER', 'get', `/api/scholarships/cycles/${c.id}`).expect(200)).body;
    expect(d.costs).toMatchObject({ cohesion: 700, refreshments: 120, misc: 80.5, total: 900.5 });
    expect(d.sessions.find((s: { id: number }) => s.id === day.id).expensesTotal).toBe(700);
    expect(d.expenses).toHaveLength(3);
  });

  it('דורש סוג, יום גיבוש של אותו מחזור, ולא מאפשר גם פעילות', async () => {
    const { c, day, study } = await mkCycle();
    const other = await prisma.scholarshipCycle.create({ data: { name: 'אחר', year: 2028 } });
    const w = await mkWorkshop([3]);
    await post({ cycleId: c.id }, 400);
    await post({ cycleId: c.id, cycleKind: 'COHESION' }, 400);
    await post({ cycleId: c.id, cycleKind: 'COHESION', cycleSessionId: study.id }, 400);
    await post({ cycleId: other.id, cycleKind: 'COHESION', cycleSessionId: day.id }, 400);
    await post({ cycleId: c.id, cycleKind: 'MISC', workshopId: w.id }, 400);
    await post({ cycleKind: 'MISC' }, 400);
  });

  it('הוצאה מבוטלת לא נספרת, ומי שלא רואה כספים לא מקבל את השורות', async () => {
    const { c } = await mkCycle();
    const created = (await post({ cycleId: c.id, cycleKind: 'MISC', amount: 300 }, 201)).body;
    await as('FINANCE_MANAGER', 'post', `/api/finance/expenses/${created.id}/cancel`, { reason: 'טעות' }).expect(200);
    const d = (await as('FINANCE_MANAGER', 'get', `/api/scholarships/cycles/${c.id}`).expect(200)).body;
    expect(d.costs.misc).toBe(0);
    const w = (await as('WORKSHOP_MANAGER', 'get', `/api/scholarships/cycles/${c.id}`).expect(200)).body;
    expect(w.expenses).toEqual([]);
  });
});
