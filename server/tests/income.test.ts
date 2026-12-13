import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath } from '../src/auth/permissions';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** הכנסות: יחידת הכנסה (תמיכה, תרומה, שווה כסף, ברטר) ושורות ההכנסה שלה */
const app = createApp();
const api = () => request(app);
const today = todayDateOnly();

beforeEach(async () => { await resetDb(); });

const fund = async () => (await api().post('/api/finance/income/funds').send({ name: 'קרן בדויה' }).expect(201)).body.id as number;
const party = async (role = 'DONOR') => (await api().post('/api/finance/income/parties').send({ name: 'תורם בדוי', role, type: 'PERSON' }).expect(201)).body.id as number;
const unit = async (body: Record<string, unknown>) => (await api().post('/api/finance/income/units').send(body).expect(201)).body;
const overview = async () => (await api().get('/api/finance/income').expect(200)).body;
const subcategory = () => prisma.expenseSubcategory.create({ data: { category: 'GENERAL', name: 'ציוד לבדיקה' } });
const vendor = () => prisma.vendor.create({ data: { name: 'ספק בדוי', kind: 'REGULAR' } });

describe('הכנסות', () => {
  it('שייך לאזור הכספים', () => {
    expect(areaOfPath('/finance/income')).toBe('finance');
    expect(areaOfPath('/finance/income/units/3/lines')).toBe('finance');
  });

  it('תמיכה עם לוח תשלומים: כל תשלום הוא שורת הכנסה, עתידית או ממתינה לאישור', async () => {
    const u = await unit({
      kind: 'SUPPORT', title: 'תמיכה שנתית', fundId: await fund(), amount: 30000,
      payments: [{ date: addDays(today, -1), amount: 10000 }, { date: addDays(today, 60), amount: 20000 }],
    });
    expect(u).toMatchObject({ kindLabel: 'תמיכה', status: 'WAITING_PLAN', fundName: 'קרן בדויה', received: 0 });
    expect(u.lines.map((l: { status: string }) => l.status)).toEqual(['AWAITING_CONFIRM', 'FUTURE']);
  });

  it('שורה נעשית הכנסה בפועל רק באישור, ואז נספרת', async () => {
    const u = await unit({ kind: 'SUPPORT', title: 'תמיכה', fundId: await fund(), amount: 500, payments: [{ date: addDays(today, -1), amount: 500 }] });
    expect((await api().get('/api/finance/todo').expect(200)).body.incomeToConfirm).toHaveLength(1);
    await api().post(`/api/finance/income/lines/${u.lines[0].id}/receive`).send({ receivedDate: today, method: 'TRANSFER', receipt: '17' }).expect(200);
    const [after] = (await overview()).units;
    expect(after).toMatchObject({ received: 500 });
    expect(after.lines[0]).toMatchObject({ status: 'RECEIVED', receivedDate: today, receipt: '17' });
    expect((await api().get('/api/finance/todo')).body.incomeToConfirm).toHaveLength(0);
    await api().post(`/api/finance/income/lines/${u.lines[0].id}/receive`).send({ receivedDate: today }).expect(409);
    await api().post(`/api/finance/income/lines/${u.lines[0].id}/cancel`).expect(409);
  });

  it('תרומה כספית שהתקבלה: שורה אחת, כבר בפועל', async () => {
    const u = await unit({ kind: 'DONATION', partyId: await party(), amount: 180, date: today, received: true, method: 'CASH' });
    expect(u).toMatchObject({ title: 'תורם בדוי', received: 180 });
    expect(u.lines).toHaveLength(1);
  });

  it('תרומה עתידית לא נספרת עד שמאשרים', async () => {
    const u = await unit({ kind: 'DONATION', partyId: await party(), amount: 180, date: addDays(today, 30) });
    expect(u.lines[0].status).toBe('FUTURE');
    expect(u.received).toBe(0);
  });

  it('תמיכה חייבת קרן ושם, ותרומה חייבת תורם', async () => {
    const a = await api().post('/api/finance/income/units').send({ kind: 'SUPPORT', amount: 100 }).expect(400);
    expect(Object.keys(a.body.error.details.fields).sort()).toEqual(['fundId', 'title']);
    const b = await api().post('/api/finance/income/units').send({ kind: 'DONATION', amount: 100, date: today }).expect(400);
    expect(b.body.error.details.fields.partyId).toBeTruthy();
  });

  it('ברטר: נוצרות שורת הכנסה ושורת הוצאה באותו שווי, וביטול מבטל את שתיהן', async () => {
    const sub = await subcategory();
    const v = await vendor();
    const u = await unit({ kind: 'BARTER', vendorId: v.id, amount: 900, date: today, subcategoryId: sub.id, description: 'ציוד תמורת שימוש במבנה' });
    expect(u.received).toBe(900);
    const expense = await prisma.expense.findUniqueOrThrow({ where: { id: u.expenseId } });
    expect(expense).toMatchObject({ amount: 900, method: 'BARTER', paidDate: today, vendorId: v.id, payeeName: 'ספק בדוי' });
    // שורת ההוצאה שייכת לכרטיס ההכנסה, ולא מבטלים אותה לבדה
    const alone = await api().post(`/api/finance/expenses/${expense.id}/cancel`).send({ reason: 'x' });
    expect(alone.body.error.code).toBe('LINKED_TO_INCOME');
    await api().post(`/api/finance/income/units/${u.id}/cancel`).expect(200);
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } })).cancelledAt).not.toBeNull();
    const [after] = (await overview()).units;
    expect(after).toMatchObject({ cancelled: true, received: 0 });
  });

  it('שווה כסף מגורם תומך, וברטר חייב ספק', async () => {
    const sub = await subcategory();
    const u = await unit({ kind: 'IN_KIND', partyId: await party('SUPPORTER'), amount: 300, date: today, subcategoryId: sub.id, description: 'סדנה במתנה' });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: u.expenseId } })).method).toBe('IN_KIND');
    const res = await api().post('/api/finance/income/units').send({ kind: 'BARTER', amount: 1, date: today }).expect(400);
    expect(Object.keys(res.body.error.details.fields).sort()).toEqual(['subcategoryId', 'vendorId']);
  });

  it('סטטוס ותשלום נוסף לתמיכה', async () => {
    const u = await unit({ kind: 'SUPPORT', title: 'תמיכה', fundId: await fund(), amount: 1000 });
    expect(u.lines).toHaveLength(0);
    expect((await api().post(`/api/finance/income/units/${u.id}/status`).send({ status: 'ACTIVE' }).expect(200)).body.status).toBe('ACTIVE');
    expect((await api().post(`/api/finance/income/units/${u.id}/lines`).send({ date: today, amount: 400 }).expect(201)).body.lines).toHaveLength(1);
  });
});
