import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** אלו לאלו באתר: פרסום, שאלות מועמדות והגשת מועמדות לפי טלפון */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1';
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); delete process.env.SITE_API_KEY; });

const cycle = async () => (await api().post('/api/mutual/cycles').send({ name: 'אלו לאלו', year: 2027, plannedSessions: 6 }).expect(201)).body;
const member = (phone = '0521110000') => prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone, phoneNormalized: phone, joinDate: new Date('2024-01-01') } });

describe('פרסום מחזור באתר', () => {
  it('נחסם בלי תיאור קצר ומעוצב, ואז מופיע באתר עם סטטוס לפי ההרשמה', async () => {
    const c = await cycle();
    expect((await api().get(`${SITE}/mutual/cycles`).expect(200)).body.items).toEqual([]);
    expect((await api().put(`/api/mutual/cycles/${c.id}`).send({ sitePublished: true }).expect(409)).body.error.code).toBe('CONTENT_MISSING');
    await api().put(`/api/mutual/cycles/${c.id}`).send({ shortDescription: 'קצר', richDescription: '## כותרת', sitePublished: true }).expect(200);
    const soon = (await api().get(`${SITE}/mutual/cycles`).expect(200)).body.items[0];
    expect(soon).toMatchObject({ id: c.id, status: 'SOON', shortDescription: 'קצר', questions: [], editUrl: expect.stringContaining(`/mutual/${c.id}`) });
    await api().put(`/api/mutual/cycles/${c.id}`).send({ registrationOpen: true }).expect(200);
    expect((await api().get(`${SITE}/mutual/cycles`).expect(200)).body.items[0].status).toBe('OPEN');
  });
});

describe('הגשת מועמדות מהאתר', () => {
  it('שאלות מוצגות, תשובות נשמרות כטקסט, חובה נבדקת, וכפילות נדחית', async () => {
    const c = await cycle();
    await api().put(`/api/mutual/cycles/${c.id}`).send({ shortDescription: 'קצר', richDescription: 'ארוך', registrationOpen: true }).expect(200);
    const qs = (await api().post(`/api/mutual/cycles/${c.id}/questions`).send({ text: 'למה את/ה מעוניין/ת?', type: 'TEXT', required: true }).expect(201)).body;
    await api().post(`/api/mutual/cycles/${c.id}/questions`).send({ text: 'איזה תחום?', type: 'SINGLE_CHOICE', required: false, options: [{ label: 'ציור' }, { label: 'מוזיקה' }] }).expect(201);
    const listed = (await api().get(`${SITE}/mutual/cycles`).expect(200)).body.items[0].questions;
    expect(listed).toHaveLength(2);
    const m = await member();
    expect((await api().post(`${SITE}/mutual/cycles/${c.id}/apply`).send({ phone: m.phone, responses: [] }).expect(422)).body.error.code).toBe('ANSWERS_INVALID');
    await api().post(`${SITE}/mutual/cycles/${c.id}/apply`).send({ phone: m.phone, responses: [{ questionId: qs[0].id, textValue: 'כי אכפת לי' }, { questionId: listed[1].id, optionId: listed[1].options[1].id }] }).expect(201);
    const cand = await prisma.mutualCandidate.findFirstOrThrow({ where: { cycleId: c.id } });
    expect(cand.answers).toContain('כי אכפת לי');
    expect(cand.answers).toContain('מוזיקה');
    expect((await api().post(`${SITE}/mutual/cycles/${c.id}/apply`).send({ phone: m.phone, responses: [{ questionId: qs[0].id, textValue: 'שוב' }] }).expect(409)).body.error.code).toBe('ALREADY_APPLIED');
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'mutual.received' } })).toBe(1);
  });

  it('הרשמה סגורה, לא חבר, ומחזור לא קיים', async () => {
    const c = await cycle();
    const m = await member();
    expect((await api().post(`${SITE}/mutual/cycles/${c.id}/apply`).send({ phone: m.phone }).expect(409)).body.error.code).toBe('REGISTRATION_CLOSED');
    await api().put(`/api/mutual/cycles/${c.id}`).send({ shortDescription: 'קצר', richDescription: 'ארוך', registrationOpen: true }).expect(200);
    expect((await api().post(`${SITE}/mutual/cycles/${c.id}/apply`).send({ phone: '0500000000' }).expect(404)).body.error.code).toBe('NOT_A_MEMBER');
    await api().post(`${SITE}/mutual/cycles/9999/apply`).send({ phone: m.phone }).expect(404);
  });
});
