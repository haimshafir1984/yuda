import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { flushAccessLog } from '../src/auth/accessLog';
import * as accounts from '../src/auth/accountService';
import { configErrors } from '../src/auth/config';
import { prisma } from '../src/db';
import { loginLimiter } from '../src/routes/auth';
import { resetDb } from './helpers';

/** מצב בדיקות (AUTH_MODE=test): רק מיילים שהוגדרו בסביבה, עם סיסמה אחת מהסביבה, ובוחרים כל תפקיד */
const saved = { ...process.env };
const KEYS = ['AUTH_MODE', 'PUBLIC_BASE_URL', 'LOGIN_EMAILS', 'LOGIN_PASSWORD', 'AUTH_DISABLED'];
const EMAIL = 'tester@example.org';
const PASSWORD = 'Zz987654';
const ENV = { AUTH_MODE: 'test', PUBLIC_BASE_URL: 'https://crm.example.org', LOGIN_EMAILS: ' Tester@Example.org , second@example.org', LOGIN_PASSWORD: PASSWORD };
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  Object.assign(process.env, ENV, { AUTH_DISABLED: '1' });
  app = createApp();
});
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(async () => {
  Object.assign(process.env, ENV);
  await flushAccessLog();
  await resetDb();
  accounts.resetLoginFailures();
  loginLimiter.reset();
});

const login = async (email: string, password: string) => {
  const r = await request(app).post('/api/auth/login').send({ email, password });
  const cookie = r.status === 200 ? (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0] : '';
  return { status: r.status, body: r.body, cookie };
};
const get = (path: string, cookie: string) => request(app).get(path).set('Cookie', cookie);
const pick = (cookie: string, role: string) => request(app).post('/api/auth/role').set('Cookie', cookie).send({ role });

describe('מצב בדיקות', () => {
  it('חייבים להגדיר מייל, סיסמה וכתובת https. APP_SECRET לא נדרש', () => {
    expect(configErrors(ENV)).toEqual([]);
    expect(configErrors({ AUTH_MODE: 'test' })).toHaveLength(2);
  });

  it('בלי כניסה אין גישה, גם לא בכותרת ההדגמה', async () => {
    await request(app).get('/api/members').set('x-demo-user', '1').expect(401);
  });

  it('מייל מהרשימה והסיסמה: נכנסים ובוחרים כל תפקיד', async () => {
    const r = await login(EMAIL, PASSWORD);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ roleRequired: true, authMode: 'test' });
    const roles = r.body.user.roles.map((x: { role: string }) => x.role);
    expect(roles).toEqual(expect.arrayContaining(['GENERAL_MANAGER', 'SOCIAL_WORKER', 'NURSE', 'FINANCE_MANAGER']));
    // הדגמה: "רואה הכל" ראשון ברשימה
    expect(roles[0]).toBe('DEMO_ADMIN');
    const all = await pick(r.cookie, 'DEMO_ADMIN').expect(200);
    expect(Object.values(all.body.permissions).every((l) => l === 3)).toBe(true);
    await get('/api/treatments', r.cookie).expect(200);
    await pick(r.cookie, 'SOCIAL_WORKER').expect(200);
    await get('/api/members', r.cookie).expect(200);
    await login(EMAIL, PASSWORD);
    expect(await prisma.appUser.count()).toBe(1);
  });

  it('מייל שלא ברשימה לא נכנס, גם אם הוא משתמש קיים במערכת', async () => {
    await prisma.appUser.create({ data: { name: 'ישן', email: 'old@example.org', role: 'GENERAL_MANAGER' } });
    expect((await login('old@example.org', PASSWORD)).status).toBe(401);
    expect((await login('nobody@example.org', PASSWORD)).status).toBe(401);
    expect((await login(EMAIL, 'wrong111')).status).toBe(401);
  });

  it('מייל שהוסר מההגדרות מנותק מיד', async () => {
    const r = await login(EMAIL, PASSWORD);
    await pick(r.cookie, 'GENERAL_MANAGER');
    process.env.LOGIN_EMAILS = 'second@example.org';
    await get('/api/members', r.cookie).expect(401);
  });

  it('אין ניהול סיסמאות ומשתמשים במצב הזה', async () => {
    const r = await login(EMAIL, PASSWORD);
    await pick(r.cookie, 'GENERAL_MANAGER');
    await request(app).post('/api/users').set('Cookie', r.cookie).send({ name: 'חדש', email: 'x@example.org', role: 'NURSE' }).expect(404);
    await request(app).post('/api/auth/password').set('Cookie', r.cookie).send({ current: PASSWORD, next: 'abc12345' }).expect(404);
  });
});
