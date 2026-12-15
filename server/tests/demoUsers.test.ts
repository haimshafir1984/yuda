import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { assignableNames, ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

/** ניהול משתמשים בהדגמה: הוספה, שינוי תפקיד והשבתה בלי מייל וסיסמה */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });

beforeEach(async () => {
  process.env.AUTH_DISABLED = '0';
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

describe('משתמשי הדגמה', () => {
  it('מנהל כללי מוסיף עו"סית חדשה והיא מופיעה ברשימת הגורמים', async () => {
    const res = await api().post('/api/users/quick').set(as('GENERAL_MANAGER')).send({ name: 'דנה בדויה', role: 'SOCIAL_WORKER' }).expect(201);
    expect(res.body).toMatchObject({ name: 'דנה בדויה', role: 'SOCIAL_WORKER', active: true });
    expect(await assignableNames(['SOCIAL_WORKER'])).toContain('דנה בדויה');
    expect((await api().post('/api/users/quick').set(as('GENERAL_MANAGER')).send({ name: 'דנה בדויה', role: 'NURSE' }).expect(409)).body.error.code).toBe('USER_EXISTS');
  });

  it('שינוי תפקיד והשבתה מוציאים אותה מהרשימה', async () => {
    const id = (await api().post('/api/users/quick').set(as('GENERAL_MANAGER')).send({ name: 'דנה בדויה', role: 'SOCIAL_WORKER' }).expect(201)).body.id;
    await api().patch(`/api/users/${id}/quick`).set(as('GENERAL_MANAGER')).send({ role: 'NURSE', extraRoles: ['MEDIATOR'] }).expect(200);
    expect(await assignableNames(['SOCIAL_WORKER'])).not.toContain('דנה בדויה');
    expect(await assignableNames(['MEDIATOR'])).toContain('דנה בדויה');
    await api().patch(`/api/users/${id}/quick`).set(as('GENERAL_MANAGER')).send({ active: false }).expect(200);
    expect(await assignableNames(['NURSE', 'MEDIATOR'])).not.toContain('דנה בדויה');
  });

  it('אי אפשר לשנות את עצמך, ורק מנהל כללי מורשה', async () => {
    const me = Number(ids.GENERAL_MANAGER);
    expect((await api().patch(`/api/users/${me}/quick`).set(as('GENERAL_MANAGER')).send({ active: false }).expect(409)).body.error.code).toBe('SELF_CHANGE');
    await api().post('/api/users/quick').set(as('SOCIAL_WORKER')).send({ name: 'אחר בדוי', role: 'NURSE' }).expect(403);
    await api().patch(`/api/users/${me}/quick`).set(as('LEAD_SOCIAL_WORKER')).send({ active: false }).expect(403);
  });
});
