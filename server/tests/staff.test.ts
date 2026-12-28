import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath } from '../src/auth/permissions';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** כרטיס איש צוות: פרטים, חבר מקושר, תעודות, הזמנות והחזרים. מוגבל להגדרות (מנהל כללי) */
const app = createApp();
const api = () => request(app);
const PDF = Buffer.from('%PDF-1.4\n%test\n');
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

describe('כרטיס איש צוות', () => {
  it('הכתובות שייכות להגדרות, ורק מנהל כללי נכנס', async () => {
    expect(areaOfPath('/staff')).toBe('settings');
    expect(areaOfPath('/staff/3/files/9/download')).toBe('settings');
    await api().get('/api/staff').set(as('SOCIAL_WORKER')).expect(403);
    const list = (await api().get('/api/staff').set(as('GENERAL_MANAGER')).expect(200)).body;
    expect(list.length).toBeGreaterThan(3);
    expect(list[0]).toHaveProperty('roles');
  });

  it('עדכון טלפון, הערות וקישור לחבר, ואותו חבר לא מקושר לשניים', async () => {
    const m = await prisma.member.create({ data: { firstName: 'חבר', lastName: 'בדוי', phone: '0521110000', phoneNormalized: '0521110000', joinDate: parseDateOnly('2024-01-01') } });
    const a = ids.SOCIAL_WORKER; const b = ids.NURSE;
    const card = (await api().put(`/api/staff/${a}`).set(as('GENERAL_MANAGER')).send({ phone: '050-0000000', notes: 'הערה', memberId: m.id }).expect(200)).body;
    expect(card).toMatchObject({ phone: '050-0000000', notes: 'הערה', member: { id: m.id, name: 'חבר בדוי' } });
    await api().put(`/api/staff/${b}`).set(as('GENERAL_MANAGER')).send({ memberId: m.id }).expect(409);
    await api().put(`/api/staff/${b}`).set(as('GENERAL_MANAGER')).send({ memberId: 99999 }).expect(400);
    // הקישור לחבר לא ניתן לניתוק, ושדה שלא נשלח לא נמחק
    await api().put(`/api/staff/${a}`).set(as('GENERAL_MANAGER')).send({ memberId: null }).expect(409);
    const kept = (await api().put(`/api/staff/${a}`).set(as('GENERAL_MANAGER')).send({ jobTitle: 'רכזת' }).expect(200)).body;
    expect(kept).toMatchObject({ notes: 'הערה', jobTitle: 'רכזת', member: { id: m.id } });
  });

  it('תעודה מועלית ומורדת רק דרך הכרטיס של אותו איש צוות', async () => {
    const up = (id: string) => api().post(`/api/staff/${id}/files?name=cert.pdf`).set(as('GENERAL_MANAGER')).set('Content-Type', 'application/octet-stream').send(PDF);
    const card = (await up(ids.NURSE).expect(201)).body;
    expect(card.files).toHaveLength(1);
    const fid = card.files[0].id;
    const dl = await api().get(`/api/staff/${ids.NURSE}/files/${fid}/download`).set(as('GENERAL_MANAGER')).expect(200);
    expect(dl.headers['content-type']).toContain('application/pdf');
    await api().get(`/api/staff/${ids.SOCIAL_WORKER}/files/${fid}/download`).set(as('GENERAL_MANAGER')).expect(404);
    await api().post(`/api/staff/${ids.NURSE}/files?name=x.pdf`).set(as('GENERAL_MANAGER')).set('Content-Type', 'application/octet-stream').send(Buffer.from('not a pdf')).expect(415);
  });

  it('הזמנות והחזרים של איש הצוות מופרדים בכרטיס', async () => {
    const sub = await prisma.expenseSubcategory.create({ data: { category: 'GENERAL', name: 'כללי' } });
    const mk = (kind: string, amount: number) => prisma.expenseOrder.create({ data: { kind, ordererId: Number(ids.SOCIAL_WORKER), ordererName: 'x', subcategoryId: sub.id, lines: { create: [{ amount }] } } });
    await mk('GENERAL', 100); await mk('REIMBURSEMENT', 40);
    const card = (await api().get(`/api/staff/${ids.SOCIAL_WORKER}`).set(as('GENERAL_MANAGER')).expect(200)).body;
    expect(card.ordersPlaced).toMatchObject([{ kind: 'GENERAL', amount: 100 }]);
    expect(card.refunds).toMatchObject([{ kind: 'REIMBURSEMENT', amount: 40 }]);
  });
});

describe('איש צוות חדש', () => {
  const gm = () => as('GENERAL_MANAGER');
  const member = (data: object = {}) => prisma.member.create({ data: { firstName: 'חברה', lastName: 'בדויה', phone: '0523330000', phoneNormalized: '0523330000', email: 'staff-member@example.org', joinDate: parseDateOnly('2024-01-01'), ...data } });

  it('בלי גישה למערכת: נשמר עם תפקיד, לא מופיע במשתמשים ולא יכול להיכנס', async () => {
    const card = (await api().post('/api/staff').set(gm()).send({ name: 'מבשלת בדויה', phone: '521234567', jobTitle: 'מבשלת', systemAccess: false }).expect(201)).body;
    expect(card).toMatchObject({ jobTitle: 'מבשלת', systemAccess: false, roles: [], phone: '0521234567', memberId: null });
    await api().post('/api/auth/login').send({ userId: card.id }).expect(404);
    const demo = (await api().get('/api/auth/demo-users')).body;
    expect(JSON.stringify(demo)).not.toContain('מבשלת בדויה');
    expect(JSON.stringify((await api().get('/api/users').set(gm()).expect(200)).body)).not.toContain('מבשלת בדויה');
    await api().patch(`/api/users/${card.id}/quick`).set(gm()).send({ role: 'NURSE' }).expect(404);
    process.env.AUTH_DISABLED = '0';
    await api().get('/api/members').set('x-demo-user', String(card.id)).expect(401);
    process.env.AUTH_DISABLED = '1';
  });

  it('חבר בחצר: שם, טלפון ומייל מהכרטיס, והקישור לא משתנה', async () => {
    const m = await member();
    const card = (await api().post('/api/staff').set(gm()).send({ memberId: m.id, systemAccess: true, role: 'NURSE' }).expect(201)).body;
    expect(card).toMatchObject({ name: 'חברה בדויה', phone: '0523330000', email: 'staff-member@example.org', memberId: m.id, systemAccess: true });
    expect(card.roles.map((r: { key: string }) => r.key)).toEqual(['NURSE']);
    await api().put(`/api/staff/${card.id}`).set(gm()).send({ memberId: null }).expect(409);
    await api().put(`/api/staff/${card.id}`).set(gm()).send({ notes: 'הערה' }).expect(200);
    await api().post('/api/staff').set(gm()).send({ memberId: m.id, systemAccess: false }).expect(409);
  });

  it('חבר מורחק או לא פעיל לא יכול להיות איש צוות, וחייבים תפקיד כשיש גישה', async () => {
    for (const status of ['REMOVED_TEMP', 'INACTIVE']) {
      const m = await member({ status, firstName: status });
      await api().post('/api/staff').set(gm()).send({ memberId: m.id, systemAccess: false }).expect(409);
    }
    await api().post('/api/staff').set(gm()).send({ name: 'בלי תפקיד', systemAccess: true }).expect(400);
  });

  it('רק ניהול בהגדרות יוצר איש צוות', async () => {
    await api().post('/api/staff').set(as('SOCIAL_WORKER')).send({ name: 'לא מורשה', systemAccess: false }).expect(403);
  });
});
