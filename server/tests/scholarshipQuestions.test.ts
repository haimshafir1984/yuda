import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** שאלות טופס המועמדות של מחזור מלגות: מוגדרות ב-CRM, האתר שואב אותן ושולח תשובות */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1/scholarships';
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; delete process.env.SITE_API_KEY; await resetDb(); await ensureDefaultTemplates(); n = 0; });

const member = () => {
  n += 1;
  const d = `050001${String(n).padStart(4, '0')}`;
  return prisma.member.create({ data: { firstName: `סטודנט${n}`, lastName: 'בדוי', phone: d, phoneNormalized: d, joinDate: parseDateOnly('2024-01-01') } });
};
async function openCycle() {
  const c = (await api().post('/api/scholarships/cycles').send({ name: 'נופל וקם', year: 2027, startDate: '2027-10-12', weekday: 2 }).expect(201)).body;
  await api().put(`/api/scholarships/cycles/${c.id}`).send({ registrationOpen: true, shortDescription: 'קצר', richDescription: '<p>מלא</p>' }).expect(200);
  return c.id as number;
}
const ask = (id: number, body: object) => api().post(`/api/scholarships/cycles/${id}/questions`).send(body);

describe('שאלות טופס המועמדות', () => {
  it('הגדרה, עריכה, מחיקה וסדר, ושאלת בחירה דורשת שתי אפשרויות', async () => {
    const id = await openCycle();
    await ask(id, { text: 'למה מתאים לך?', type: 'TEXT', required: true }).expect(201);
    await ask(id, { text: 'איזה תחום?', type: 'SINGLE_CHOICE', options: [{ label: 'א' }] }).expect(400);
    const list = (await ask(id, { text: 'איזה תחום?', type: 'MULTI_CHOICE', options: [{ label: 'חינוך' }, { label: 'רווחה' }] }).expect(201)).body;
    expect(list.map((q: { text: string }) => q.text)).toEqual(['למה מתאים לך?', 'איזה תחום?']);
    const [a, b] = list as { id: number }[];
    const edited = (await api().put(`/api/scholarships/questions/${b.id}`).send({ text: 'באילו תחומים?', type: 'MULTI_CHOICE', required: true, options: [{ label: 'חינוך' }, { label: 'רווחה' }, { label: 'בריאות' }] }).expect(200)).body;
    expect(edited[1]).toMatchObject({ text: 'באילו תחומים?', required: true });
    expect(edited[1].options).toHaveLength(3);
    const swapped = (await api().put(`/api/scholarships/cycles/${id}/questions-order`).send({ ids: [b.id, a.id] }).expect(200)).body;
    expect(swapped[0].id).toBe(b.id);
    await api().put(`/api/scholarships/cycles/${id}/questions-order`).send({ ids: [a.id] }).expect(422);
    expect((await api().delete(`/api/scholarships/questions/${a.id}`).expect(200)).body).toHaveLength(1);
  });

  it('האתר מקבל את השאלות במחזורים שלו ללא שדות פנימיים', async () => {
    const id = await openCycle();
    await ask(id, { text: 'שאלה', type: 'SINGLE_CHOICE', required: true, options: [{ label: 'כן' }, { label: 'לא' }] }).expect(201);
    const item = (await api().get(`${SITE}/cycles`).expect(200)).body.items[0];
    expect(item.questions).toEqual([{ id: expect.any(Number), text: 'שאלה', type: 'SINGLE_CHOICE', required: true, options: [{ id: expect.any(Number), label: 'כן' }, { id: expect.any(Number), label: 'לא' }] }]);
  });

  it('הגשה: חובה למלא, אפשרות לא תקפה נדחית, ותשובות נשמרות כטקסט קריא בכרטיס המועמד', async () => {
    const id = await openCycle();
    const qs = (await ask(id, { text: 'למה מתאים לך?', type: 'TEXT', required: true }).expect(201)).body;
    const q2 = (await ask(id, { text: 'תחומים', type: 'MULTI_CHOICE', options: [{ label: 'חינוך' }, { label: 'רווחה' }] }).expect(201)).body[1];
    const m = await member();
    const apply = (body: object) => api().post(`${SITE}/cycles/${id}/apply`).send({ phone: m.phone, ...body });
    const missing = await apply({ responses: [] }).expect(422);
    expect(missing.body.error.details.errors[qs[0].id]).toBe('שאלת חובה');
    await apply({ responses: [{ questionId: qs[0].id, textValue: 'כי' }, { questionId: q2.id, optionIds: [999999] }] }).expect(422);
    await apply({ responses: [{ questionId: 424242, textValue: 'x' }] }).expect(422);
    await apply({ responses: [{ questionId: qs[0].id, textValue: 'אני רוצה ללמוד' }, { questionId: q2.id, optionIds: [q2.options[1].id] }] }).expect(201);
    const cand = await prisma.scholarshipCandidate.findFirstOrThrow({ where: { cycleId: id } });
    expect(cand.answers).toBe('למה מתאים לך?\nאני רוצה ללמוד\n\nתחומים\nרווחה');
    const detail = (await api().get(`/api/scholarships/cycles/${id}`).expect(200)).body;
    expect(detail.candidates[0].answers).toContain('אני רוצה ללמוד');
  });

  it('מחזור בלי שאלות מובנות: טקסט חופשי כמו קודם', async () => {
    const id = await openCycle();
    const m = await member();
    await api().post(`${SITE}/cycles/${id}/apply`).send({ phone: m.phone, answers: 'סיפור חופשי' }).expect(201);
    expect((await prisma.scholarshipCandidate.findFirstOrThrow({ where: { cycleId: id } })).answers).toBe('סיפור חופשי');
  });

  it('מחיקת שאלה לא פוגעת בתשובות של מועמדים קיימים', async () => {
    const id = await openCycle();
    const [q] = (await ask(id, { text: 'שאלה', type: 'TEXT' }).expect(201)).body;
    const m = await member();
    await api().post(`${SITE}/cycles/${id}/apply`).send({ phone: m.phone, responses: [{ questionId: q.id, textValue: 'תשובה' }] }).expect(201);
    await api().delete(`/api/scholarships/questions/${q.id}`).expect(200);
    expect((await prisma.scholarshipCandidate.findFirstOrThrow({ where: { cycleId: id } })).answers).toContain('תשובה');
  });
});
