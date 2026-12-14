import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { requiredLevel, LEVEL } from '../src/auth/permissions';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** הסרה של חברים וסדנאות: לא נמחקים, רק לא מופיעים, ואפשר להחזיר */
const app = createApp();
const api = () => request(app);
let seq = 0;

const member = async () => {
  seq += 1;
  const phone = `054-73000${String(seq).padStart(2, '0')}`;
  const r = await api().post('/api/members').send({ firstName: 'טסט', lastName: `מוסתר${seq}`, phone, gender: 'FEMALE', birthYear: 1960 }).expect(201);
  return { id: r.body.id as number, phone };
};
const workshop = async () => {
  seq += 1;
  const w = await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: `סדנת טסט ${seq}`, format: 'SINGLE', startDate: addDays(todayDateOnly(), 10), startTime: '10:00', endTime: '12:00' }).expect(201);
  await api().post(`/api/workshops/${w.body.id}/publish`).expect(200);
  return w.body.id as number;
};
const ids = async (url: string) => {
  const { body } = await api().get(url).expect(200);
  return (body.items ?? body).map((x: { id: number }) => x.id);
};

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
});

describe('הסרה', () => {
  it('דורשת הרשאת ניהול', () => {
    expect(requiredLevel('POST', '/members/3/hide')).toBe(LEVEL.MANAGE);
    expect(requiredLevel('POST', '/workshops/3/unhide')).toBe(LEVEL.MANAGE);
  });

  it('חבר שהוסר לא מופיע ברשימות, בנרשמים ובספירה, ואפשר להחזיר אותו', async () => {
    const m = await member();
    const w = await workshop();
    await api().post(`/api/workshops/${w}/registrations`).send({ memberId: m.id }).expect(201);
    await api().post(`/api/members/${m.id}/hide`).expect(200);

    expect(await ids('/api/members')).not.toContain(m.id);
    expect(await ids('/api/members?selectable=true')).not.toContain(m.id);
    expect(await ids('/api/members?hidden=true')).toEqual([m.id]);
    expect((await api().get('/api/finance/meta')).body.members).toEqual([]);
    expect((await api().get(`/api/workshops/${w}`)).body.registrantCount).toBe(0);
    expect(JSON.stringify((await api().get(`/api/workshops/${w}/registrations`)).body)).not.toContain('מוסתר');
    const sent = await api().post('/api/messages/send').send({ memberIds: [m.id], body: 'בדיקה' }).expect(201);
    expect(sent.body.results).toEqual([]);

    await api().post(`/api/members/${m.id}/unhide`).expect(200);
    expect(await ids('/api/members')).toContain(m.id);
    expect((await api().get(`/api/workshops/${w}`)).body.registrantCount).toBe(1);
  });

  it('אפשר ליצור מחדש חבר עם הטלפון של מי שהוסר, והמוסר לא מזוהה באתר הציבורי', async () => {
    const m = await member();
    const w = await workshop();
    await api().post(`/api/members/${m.id}/hide`).expect(200);
    const res = await api().post(`/api/public/workshops/${w}/check`).send({ phone: m.phone });
    expect(res.status).not.toBe(200);
    await api().post('/api/members').send({ firstName: 'טסט', lastName: 'חדש', phone: m.phone, gender: 'FEMALE', birthYear: 1960 }).expect(201);
  });

  it('כרטיס הסדנה יודע אם היא הוסרה, כדי להציג "הסרה" או "החזרה"', async () => {
    const w = await workshop();
    const hidden = async () => (await api().get(`/api/workshops/${w}`).expect(200)).body.hidden;
    expect(await hidden()).toBe(false);
    await api().post(`/api/workshops/${w}/hide`).expect(200);
    expect(await hidden()).toBe(true);
  });

  it('סדנה שהוסרה לא מופיעה, אי אפשר להירשם אליה, ואפשר להחזיר', async () => {
    const m = await member();
    const w = await workshop();
    await api().post(`/api/workshops/${w}/hide`).expect(200);
    expect(await ids('/api/workshops')).not.toContain(w);
    expect(await ids('/api/workshops?hidden=true')).toEqual([w]);
    expect((await api().get('/api/finance/meta')).body.workshops).toEqual([]);
    expect((await api().post(`/api/workshops/${w}/registrations`).send({ memberId: m.id })).status).toBe(409);
    await api().post(`/api/workshops/${w}/unhide`).expect(200);
    expect(await ids('/api/workshops')).toContain(w);
    expect((await prisma.workshop.findUniqueOrThrow({ where: { id: w } })).hiddenAt).toBeNull();
  });
});
