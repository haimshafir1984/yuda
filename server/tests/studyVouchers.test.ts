import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { memberPoints } from '../src/services/studyPointsService';
import { resetDb } from './helpers';

/** שוברי צא ולמד: המרה, מלאי, מימוש, הטבה ידנית והתחשבנות */
const app = createApp();
const api = () => request(app);
const PHONE = '050-3330001';
const CODE = '123456';
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

/** חבר מועדון עם 50 נקודות (הטבת הצטרפות) */
const setup = async (email?: string) => {
  await api().put('/api/study/points/settings').send({ launchStart: '2000-01-01', launchEnd: '2100-01-01', resetDay: null }).expect(200);
  const id = (await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'שובר', phone: PHONE, ...(email ? { email } : {}) }).expect(201)).body.id as number;
  await api().post('/api/study/club/candidates').send({ memberId: id }).expect(201);
  const c = (await api().get('/api/study/club').expect(200)).body.candidates[0];
  await api().post(`/api/study/candidates/${c.id}/decide`).send({ decision: 'APPROVE' }).expect(200);
  return id;
};
const vendor = async () => (await prisma.vendor.create({ data: { name: 'בית קפה בדוי', kind: 'REGULAR' } as never })).id;
const add = async (body: object) => (await api().post('/api/study/vouchers').send(body).expect(201)).body.vouchers.at(-1).id as number;
const choose = (voucherId: number) => api().post('/api/me/voucher/choose').send({ phone: PHONE, code: CODE, voucherId });
const area = async () => (await api().post('/api/me/lookup').send({ phone: PHONE }).expect(200)).body.study;

describe('שוברי צא ולמד', () => {
  it('שובר בית עסק: המרה, מגבלות, מימוש פעם אחת והתחשבנות שנרשמת כהוצאה', async () => {
    const m = await setup();
    const vendorId = await vendor();
    await api().post('/api/study/vouchers').send({ name: 'קפה', type: 'LOCAL', points: 20, initialStock: 5 }).expect(400);
    const v = await add({ name: 'קפה', type: 'LOCAL', points: 20, vendorId, cashValue: 25, initialStock: 5, maxPerMember: 2 });
    await api().post('/api/me/voucher/choose').send({ phone: PHONE, code: '000000', voucherId: v }).expect(403);
    await choose(v).expect(200);
    await choose(v).expect(200);
    expect((await memberPoints(m)).balance).toBe(10);
    await choose(v).expect(409);
    const issueId = (await area()).vouchers[0].id;
    await api().post('/api/me/voucher/redeem').send({ phone: PHONE, issueId }).expect(200);
    await api().post('/api/me/voucher/redeem').send({ phone: PHONE, issueId }).expect(409);
    const report = (await api().get('/api/study/voucher-payments?paid=no').expect(200)).body;
    expect(report).toMatchObject({ total: 1, amount: 25 });
    const pay = { issueIds: [issueId], amount: 25, paidDate: '2026-12-01', method: 'TRANSFER' };
    await api().post('/api/study/voucher-payments').send(pay).expect(201);
    await api().post('/api/study/voucher-payments').send(pay).expect(409);
    expect(await prisma.expense.findFirst()).toMatchObject({ amount: 25, vendorId, paidDate: '2026-12-01' });
  });

  it('שובר קנוי: דורש מייל, כל קוד מחולק פעם אחת, והמלאי לפי הקודים', async () => {
    await setup('learner@example.com');
    const v = await add({ name: 'BuyMe בדוי', type: 'PURCHASED', points: 25 });
    expect((await area()).catalog).toHaveLength(0);
    await api().post(`/api/study/vouchers/${v}/codes`).send({ codes: 'AAA-1\nAAA-1\n' }).expect(200);
    await choose(v).expect(200);
    const after = await area();
    expect(after.catalog).toHaveLength(0);
    expect(after.vouchers[0]).toMatchObject({ status: 'DELIVERED', sentTo: 'l***@example.com' });
    const mail = await prisma.outboxMessage.findFirst({ where: { templateKey: 'study.voucher.code' } });
    expect(mail).toMatchObject({ channel: 'EMAIL' });
    expect(mail!.body).toContain('AAA-1');
    expect(JSON.stringify(after)).not.toContain('AAA-1');
    await api().post('/api/me/voucher/resend').send({ phone: PHONE, issueId: after.vouchers[0].id }).expect(429);
  });

  it('הטבה ידנית: ממתינה לצוות, וביטול מחזיר נקודות ומלאי', async () => {
    const m = await setup();
    const v = await add({ name: 'סופ"ש עיוני', type: 'MANUAL', points: 50, initialStock: 1 });
    await choose(v).expect(200);
    expect((await memberPoints(m)).balance).toBe(0);
    expect((await area()).catalog).toHaveLength(0);
    const items = (await api().get('/api/home/pending').expect(200)).body.items as { key: string; count: number }[];
    expect(items.find((i) => i.key === 'study-benefits')?.count).toBe(1);
    const id = (await api().get('/api/study/vouchers').expect(200)).body.issues[0].id;
    await api().post(`/api/study/voucher-issues/${id}/cancel`).send({ note: 'טעות' }).expect(200);
    await api().post(`/api/study/voucher-issues/${id}/handled`).send({}).expect(409);
    expect((await memberPoints(m)).balance).toBe(50);
    expect((await area()).catalog).toHaveLength(1);
  });
});
