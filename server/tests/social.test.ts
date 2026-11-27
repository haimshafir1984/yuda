import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

const mkMemberBase = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'חבר', lastName: `ליווי${seq}`, phone: `053-90000${String(seq).padStart(2, '0')}`, ...over });
  return r.body.id as number;
};
/** שיוך לביטוח לאומי נקבע במערכת רק דרך תכנית אישית, ולכן בבדיקות מוגדר ישירות במסד */
const mkMember = async (over: Record<string, unknown> = {}) => {
  const m = await mkMemberBase(over);
  if (over.nationalInsurance) await prisma.member.update({ where: { id: m.id }, data: { nationalInsurance: true } });
  return m;
};
const mkRequest = async (memberId: number, over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/service-requests').send({ memberId, type: 'SUPPORT', subject: `פנייה ${seq}`, description: 'תיאור בדוי', ...over });
  expect(r.status).toBe(201);
  return r.body as { id: number; memberId: number };
};
beforeEach(async () => {
  await resetDb();
});

describe('פניות', () => {
  it('יוצרת פנייה עם היסטוריה, ומציגה בכרטיס החבר', async () => {
    const m = await mkMember();
    const r = await mkRequest(m, { assignee: 'רונית כץ', priority: 'HIGH' });
    const card = (await api().get(`/api/service-requests/${r.id}`)).body;
    expect(card).toMatchObject({ status: 'NEW', priority: 'HIGH', assignee: 'רונית כץ', source: 'MANUAL' });
    const events = (await api().get(`/api/service-requests/${r.id}/events`)).body;
    expect(events.map((e: { type: string }) => e.type).sort()).toEqual(['ASSIGNED', 'CREATED']);
    expect((await api().get(`/api/members/${m}/service-requests`)).body).toHaveLength(1);
  });

  it('אימות: חבר, סוג ונושא חובה; חבר לא קיים נדחה', async () => {
    const bad = await api().post('/api/service-requests').send({ subject: '' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields.memberId).toBeTruthy();
    expect(bad.body.error.details.fields.subject).toBeTruthy();
    expect((await api().post('/api/service-requests').send({ memberId: 99999, type: 'OTHER', subject: 'x' })).status).toBe(404);
  });

  it('מונעת יצירה כפולה מלחיצה חוזרת', async () => {
    const m = await mkMember();
    const body = { memberId: m, type: 'RIGHTS', subject: 'אותו נושא בדיוק' };
    const a = await api().post('/api/service-requests').send(body);
    const b = await api().post('/api/service-requests').send(body);
    expect(b.body.id).toBe(a.body.id);
    expect((await api().get(`/api/members/${m}/service-requests`)).body).toHaveLength(1);
  });

  it('עריכה, שיוך, סטטוס, הערה, שיחה והחלטה נשמרים בהיסטוריה', async () => {
    const r = await mkRequest(await mkMember());
    await api().put(`/api/service-requests/${r.id}`).send({ subject: 'נושא חדש', priority: 'URGENT' });
    await api().post(`/api/service-requests/${r.id}/assign`).send({ assignee: 'שירה אדלר' });
    expect((await api().post(`/api/service-requests/${r.id}/assign`).send({ assignee: 'שירה אדלר' })).status).toBe(409);
    const st = await api().post(`/api/service-requests/${r.id}/status`).send({ status: 'REVIEW' });
    expect(st.body.status).toBe('REVIEW');
    await api().post(`/api/service-requests/${r.id}/notes`).send({ text: 'הערת טיפול' });
    await api().post(`/api/service-requests/${r.id}/contacts`).send({ text: 'שיחה עם החבר', mode: 'PHONE' });
    const dec = await api().post(`/api/service-requests/${r.id}/decision`).send({ decision: 'SOCIAL_WORK_NEEDED' });
    expect(dec.body.decision).toBe('SOCIAL_WORK_NEEDED');
    expect(dec.body.status).toBe('REVIEW'); // החלטה אינה סוגרת
    const events = (await api().get(`/api/service-requests/${r.id}/events`)).body;
    expect(events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['EDITED', 'ASSIGNED', 'STATUS_CHANGE', 'NOTE', 'CONTACT', 'DECISION']));
    const change = events.find((e: { type: string }) => e.type === 'STATUS_CHANGE');
    expect(change).toMatchObject({ fromStatus: 'NEW', toStatus: 'REVIEW' });
    expect((await api().get(`/api/service-requests/${r.id}`)).body).toMatchObject({ subject: 'נושא חדש', priority: 'URGENT', assignee: 'שירה אדלר' });
  });

  it('סגירה דורשת סיבה, והפנייה לא נמחקת', async () => {
    const r = await mkRequest(await mkMember());
    const no = await api().post(`/api/service-requests/${r.id}/status`).send({ status: 'CLOSED' });
    expect(no.status).toBe(422);
    expect(no.body.error.code).toBe('REASON_REQUIRED');
    const ok = await api().post(`/api/service-requests/${r.id}/status`).send({ status: 'CLOSED', reason: 'ניתן מענה' });
    expect(ok.body).toMatchObject({ status: 'CLOSED', closeReason: 'ניתן מענה' });
    expect((await api().get('/api/service-requests').query({ status: 'CLOSED' })).body).toHaveLength(1);
  });

  it('חיפוש וסינון: חבר, מספר, סטטוס, סוג, אחראי ותאריך', async () => {
    const m1 = await mkMember({ firstName: 'ייחודי' });
    const m2 = await mkMember();
    const a = await mkRequest(m1, { type: 'RIGHTS', assignee: 'אורית לביא', openedAt: '2026-01-10' });
    await mkRequest(m2, { type: 'HEALTH', openedAt: '2026-03-10' });
    const list = (query: Record<string, string>) => api().get('/api/service-requests').query(query).then((x) => x.body as { id: number }[]);
    expect((await list({ q: 'ייחודי' })).map((x) => x.id)).toEqual([a.id]);
    expect((await list({ q: String(a.id) })).map((x) => x.id)).toEqual([a.id]);
    expect(await list({ type: 'HEALTH' })).toHaveLength(1);
    expect(await list({ assignee: 'אורית לביא' })).toHaveLength(1);
    expect(await list({ from: '2026-02-01' })).toHaveLength(1);
    expect(await list({ to: '2026-02-01' })).toHaveLength(1);
    expect(await list({ status: 'NEW', sort: 'member', order: 'asc' })).toHaveLength(2);
  });
});

describe('קשרים בין מודולים', () => {
  it('לא ניתן למחוק חבר שיש לו פנייה או ליווי, ומודולי שפ"ח, חברים וסדנאות ממשיכים לעבוד', async () => {
    const m = await mkMember();
    await mkRequest(m);
    await expect(prisma.member.delete({ where: { id: m } })).rejects.toThrow();
    expect((await api().get('/api/members')).status).toBe(200);
    expect((await api().get('/api/workshops')).status).toBe(200);
    expect((await api().get('/api/treatments')).status).toBe(200);
  });
});
