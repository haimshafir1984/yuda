import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath } from '../src/auth/permissions';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

/** אזור "קשר משפחתי": אירועים וגישור משפחתי באותה הרשאה, והחיבור לאתר */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });

beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  delete process.env.SITE_API_KEY;
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

describe('גישור משפחתי שייך לאזור קשר משפחתי', () => {
  it('כל כתובות הגישור והמפגשים החיצוניים בהרשאת "קשר משפחתי"', () => {
    for (const path of ['/mediations', '/mediations/5', '/mediations/5/contacts', '/external-parent-meetings', '/members/7/mediations', '/family', '/members/7/family'])
      expect(areaOfPath(path), path).toBe('family');
  });

  it.each([
    ['MEDIATOR', 200], ['SOCIAL_WORKER', 200], ['LEAD_SOCIAL_WORKER', 200], ['DEMO_ADMIN', 200],
    ['NURSE', 403], ['GENERAL_MANAGER', 403], ['FINANCE_MANAGER', 403], ['PROGRAM_COORDINATOR', 403], ['WORKSHOP_MANAGER', 403], ['IDENTITY_COORDINATOR', 403], ['INTAKE_COORDINATOR', 403],
  ])('%s: גישור ומפגשים חיצוניים -> %i', async (role, status) => {
    process.env.AUTH_DISABLED = '0';
    for (const path of ['/api/mediations', '/api/external-parent-meetings', '/api/family'])
      expect((await api().get(path).set(as(role))).status, `${role} ${path}`).toBe(status);
  });

  it('מגשר רואה גם את רשימת הגישורים וגם את אזור קשר משפחתי, אבל לא תלונות', async () => {
    process.env.AUTH_DISABLED = '0';
    expect((await api().get('/api/complaints').set(as('MEDIATOR'))).status).toBe(403);
  });
});

describe('ערב הורים דרך האתר', () => {
  const PHONE = '050-7770600';
  const evening = async (over: Record<string, unknown> = {}) =>
    (await prisma.workshop.create({ data: { kind: 'EVENT', name: 'ערב הורים בדוי', format: 'SINGLE', status: 'PUBLISHED', familyType: 'PARENTS_EVENING', ...over } })).id;

  it('ברשימה ובפרטי הפעילות מסומן שזה ערב הורים, ובפרטים יש את אפשרויות הבחירה', async () => {
    const id = await evening();
    const regular = (await prisma.workshop.create({ data: { kind: 'EVENT', name: 'אירוע רגיל', format: 'SINGLE', status: 'PUBLISHED' } })).id;
    const list = (await api().get('/api/site/v1/activities').expect(200)).body.items as { id: number; isParentsEvening: boolean }[];
    expect(list.find((a) => a.id === id)?.isParentsEvening).toBe(true);
    expect(list.find((a) => a.id === regular)?.isParentsEvening).toBe(false);
    const detail = (await api().get(`/api/site/v1/activities/${id}`).expect(200)).body;
    expect(Object.keys(detail.familyChoices)).toEqual(['FATHER', 'MOTHER', 'BOTH', 'CONSULT']);
    expect(detail.familyChoices.CONSULT).toContain('יש לי קושי סביב הנושא');
    expect(detail).not.toHaveProperty('familyType');
  });

  it('רישום עם בחירה: ממתין לאישור, האורחים נוצרים, ובלי בחירה נדחה', async () => {
    await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'הורים', phone: PHONE }).expect(201);
    const id = await evening();
    const missing = await api().post(`/api/site/v1/activities/${id}/register`).send({ phone: PHONE, answers: [] }).expect(422);
    expect(missing.body.error.code).toBe('FAMILY_CHOICE_REQUIRED');
    const ok = await api().post(`/api/site/v1/activities/${id}/register`).send({ phone: PHONE, answers: [], familyChoice: 'BOTH' }).expect(201);
    expect(ok.body.message).toMatch(/אישור/);
    const reg = await prisma.registration.findFirstOrThrow({ include: { guests: true } });
    expect(reg.approval).toBe('PENDING');
    expect(reg.guests.map((g) => g.relation).sort()).toEqual(['FATHER', 'MOTHER']);
    // לפני אישור הצוות לא נשלחה הודעת אישור
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'registration.confirmed' } })).toBe(0);
  });

  it('מפגש סיכום ופעילות הורים קבוצתית לא נפתחים להרשמה דרך האתר', async () => {
    const summary = await evening({ familyType: 'SUMMARY' });
    const group = await evening({ familyType: 'PARENTS_ACTIVITY' });
    for (const id of [summary, group]) {
      const a = (await api().get(`/api/site/v1/activities/${id}`).expect(200)).body;
      expect(a.registrationOpen).toBe(false);
      expect(a.isParentsEvening).toBe(false);
    }
  });
});

describe('כספים ותכניות אישיות באזור', () => {
  it.each([
    ['DEMO_ADMIN', 200, 200], ['LEAD_SOCIAL_WORKER', 200, 200], ['SOCIAL_WORKER', 200, 200], ['MEDIATOR', 200, 403],
    ['GENERAL_MANAGER', 200, 403], ['FINANCE_MANAGER', 200, 403], ['NURSE', 403, 403], ['WORKSHOP_MANAGER', 403, 403],
  ])('%s: כספי האזור -> %i, תכניות -> %i', async (role, money, plans) => {
    process.env.AUTH_DISABLED = '0';
    expect((await api().get('/api/family-finance').set(as(role))).status).toBe(money);
    expect((await api().get('/api/family/plans').set(as(role))).status).toBe(plans);
  });

  it('סכומים לפי אירוע: הוצאות ותרומה צבועה, בלי שמות ובלי מה שבוטל', async () => {
    const evening = (await prisma.workshop.create({ data: { kind: 'EVENT', name: 'ערב בדוי', format: 'SINGLE', familyType: 'PARENTS_EVENING', hiddenAt: new Date() } })).id;
    const subcategoryId = (await prisma.expenseSubcategory.create({ data: { category: 'ACTIVITY', name: 'כיבוד לבדיקה' } })).id;
    const expense = (over: object) => prisma.expense.create({ data: { month: '2026-12', dueDate: '2026-12-01', amount: 100, subcategoryId, workshopId: evening, payeeType: 'VENDOR', payeeName: 'ספק בדוי', ...over } });
    await expense({ paidDate: '2026-12-01' });
    await expense({ amount: 50 });
    await expense({ cancelledAt: new Date() });
    const partyId = (await api().post('/api/finance/income/parties').send({ name: 'תורם בדוי', role: 'DONOR', type: 'PERSON' }).expect(201)).body.id;
    const unit = (await api().post('/api/finance/income/units').send({ kind: 'DONATION', partyId, amount: 300, date: '2026-12-01', received: true, workshopId: evening }).expect(201)).body;
    expect(unit).toMatchObject({ workshopId: evening, workshopName: 'ערב בדוי' });
    await api().post('/api/finance/income/units').send({ kind: 'DONATION', partyId, amount: 40, date: '2026-12-30', workshopId: evening }).expect(201);
    const body = (await api().get('/api/family-finance').expect(200)).body;
    expect(body.totals).toEqual({ expenses: 150, expensesPaid: 100, donations: 340, donationsReceived: 300 });
    expect(JSON.stringify(body)).not.toContain('תורם בדוי');
    await api().post('/api/finance/income/units').send({ kind: 'DONATION', partyId, amount: 1, date: '2026-12-01', workshopId: 999999 }).expect(400);
  });

  it('תכניות: רק פעילות, עם צורך "קשרים משפחתיים" וגישור פעיל', async () => {
    const member = async (firstName: string, phone: string) => (await api().post('/api/members').send({ firstName, lastName: 'בדוי', phone }).expect(201)).body.id as number;
    const make = async (memberId: number, code: string, status: string, mediation: string | null) => {
      await prisma.personalPlan.create({ data: { memberId, socialWorker: 'עו"סית בדויה', status, needs: JSON.stringify([{ code }]) } });
      if (mediation) await prisma.mediationCase.create({ data: { memberId, mediator: 'מגשר בדוי', parents: 'FATHER', initiatedBy: 'STAFF', status: mediation, startDate: new Date() } });
    };
    await make(await member('מתאים', '0501110001'), 'FAMILY_TIES', 'ACTIVE', 'ACTIVE');
    await make(await member('צורךאחר', '0501110002'), 'SOCIAL_TIES', 'ACTIVE', 'ACTIVE');
    await make(await member('בליגישור', '0501110003'), 'FAMILY_TIES', 'ACTIVE', 'FINISHED');
    await make(await member('טיוטה', '0501110004'), 'FAMILY_TIES', 'DRAFT', 'ACTIVE');
    const rows = (await api().get('/api/family/plans').expect(200)).body as { memberName: string }[];
    expect(rows.map((r) => r.memberName)).toEqual(['מתאים בדוי']);
  });
});
