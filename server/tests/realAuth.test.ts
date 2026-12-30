import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { flushAccessLog } from '../src/auth/accessLog';
import * as accounts from '../src/auth/accountService';
import { configErrors } from '../src/auth/config';
import { base32Encode, totpAt, totpStep } from '../src/auth/crypto';
import { ensureDefaultUsers, ensureUsersOnStartup } from '../src/auth/users';
import { prisma } from '../src/db';
import { loginLimiter } from '../src/routes/auth';
import { resetDb } from './helpers';

const saved = { ...process.env };
const PASSWORD = 'Gamal-Yarok-77-Tlat';
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  Object.assign(process.env, { AUTH_MODE: 'real', APP_SECRET: 'test-only-secret-test-only-secret-1234', PUBLIC_BASE_URL: 'https://crm.example.org' });
  // נשאר דלוק בכוונה: במצב אמיתי אסור שישפיע
  process.env.AUTH_DISABLED = '1';
  app = createApp();
});
afterAll(() => {
  for (const k of ['AUTH_MODE', 'APP_SECRET', 'PUBLIC_BASE_URL', 'COOKIE_SECURE', 'AUTH_DISABLED']) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(async () => {
  await flushAccessLog();
  await resetDb();
  accounts.resetLoginFailures();
  loginLimiter.reset();
});

const tokenOf = (link: string) => link.split('/activate/')[1];

/** יוצר משתמש ומפעיל אותו עד הסוף, דרך ה-API */
const mkUser = async (role = 'GENERAL_MANAGER', email = 'manager@example.org', name = 'מנהלת בדיקה') => {
  const created = await accounts.createAccount(accounts.createUserSchema.parse({ name, email, role }), null);
  const token = tokenOf(created.activationLink);
  const step1 = await request(app).post(`/api/auth/activate/${token}/password`).send({ password: PASSWORD });
  expect(step1.status).toBe(200);
  const secret = step1.body.secret as string;
  const step2 = await request(app).post(`/api/auth/activate/${token}/confirm`).send({ code: totpAt(secret, totpStep() - 1) });
  expect(step2.status).toBe(200);
  return { id: created.user.id, email, name, secret, token, recovery: step2.body.recoveryCodes as string[] };
};
type U = Awaited<ReturnType<typeof mkUser>>;
const loginWith = (email: string, password: string, code: string) => request(app).post('/api/auth/login').send({ email, password, code });
const login = async (u: U, offset = 0) => {
  const r = await loginWith(u.email, PASSWORD, totpAt(u.secret, totpStep() + offset));
  expect(r.status).toBe(200);
  const cookie = (r.headers['set-cookie'] as unknown as string[])[0];
  return { cookie: cookie.split(';')[0], raw: cookie };
};
const get = (path: string, cookie: string) => request(app).get(path).set('Cookie', cookie);

describe('יסודות', () => {
  it('TOTP לפי וקטור הבדיקה של RFC 6238', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totpAt(secret, 1, 8)).toBe('94287082');
    expect(totpAt(secret, 37037036, 8)).toBe('07081804');
  });

  it('השרת מסרב לעלות בהגדרה לא בטוחה', () => {
    const good = { AUTH_MODE: 'real', APP_SECRET: 'x'.repeat(32), PUBLIC_BASE_URL: 'https://crm.example.org' };
    expect(configErrors(good)).toEqual([]);
    expect(configErrors({ ...good, APP_SECRET: 'short' })).toHaveLength(1);
    expect(configErrors({ ...good, AUTH_DISABLED: '1' })).toHaveLength(1);
    expect(configErrors({ ...good, PUBLIC_BASE_URL: 'http://crm.example.org' })).toHaveLength(1);
    expect(configErrors({ ...good, COOKIE_SECURE: '0' })).toHaveLength(1);
    expect(configErrors({ AUTH_MODE: 'Real' })).toHaveLength(1); // שגיאת כתיב לא מפעילה בשקט מצב הדגמה
    expect(configErrors({})).toEqual([]);
  });

  it('במצב אמיתי לא נוצרים משתמשי הדגמה', async () => {
    await ensureUsersOnStartup();
    expect(await prisma.appUser.count()).toBe(0);
  });
});

describe('אין עקיפה של ההתחברות', () => {
  it('הכותרת של ההדגמה, עוגיית ההדגמה ו-AUTH_DISABLED לא נותנים גישה', async () => {
    await ensureDefaultUsers();
    const demo = await prisma.appUser.findFirstOrThrow({ where: { role: 'DEMO_ADMIN' } });
    for (const req of [
      request(app).get('/api/members'),
      request(app).get('/api/members').set('x-demo-user', String(demo.id)),
      get('/api/members', `crm_user=${demo.id}`),
      get('/api/members', 'crm_session=made-up-token'),
    ]) expect((await req).status).toBe(401);
    expect((await request(app).get('/api/auth/demo-users')).status).toBe(404);
    expect((await request(app).post('/api/auth/login').send({ userId: demo.id })).status).toBe(400);
    expect((await request(app).post('/api/me/lookup').send({ phone: '0501111111' })).status).toBe(503);
    expect((await request(app).get('/api/auth/me')).body).toMatchObject({ user: null, authDisabled: false, authMode: 'real' });
  });

  it('כותרות אבטחה, בלי CORS, ובקשה ממקור זר נדחית', async () => {
    const r = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    // חלון חיתוך התמונות מציג את הקובץ שנבחר ככתובת blob:
    expect(r.headers['content-security-policy']).toMatch(/img-src [^;]*\bblob:/);
    expect(r.headers['strict-transport-security']).toBeDefined();
    expect(r.headers['x-powered-by']).toBeUndefined();
    const u = await mkUser();
    const { cookie } = await login(u);
    const forged = await request(app).post('/api/members').set('Cookie', cookie).set('Origin', 'https://evil.example').send({ firstName: 'a', lastName: 'b', phone: '050-0000001' });
    expect(forged.body.error.code).toBe('BAD_ORIGIN');
    expect((await request(app).post('/api/members').set('Cookie', cookie).set('Origin', 'https://crm.example.org').send({ firstName: 'אא', lastName: 'בב', phone: '050-0000001' })).status).toBe(201);
  });
});

describe('הפעלת חשבון', () => {
  it('סיסמה חלשה נדחית, קוד שגוי לא מפעיל, והקישור נשרף אחרי ההפעלה', async () => {
    const created = await accounts.createAccount(accounts.createUserSchema.parse({ name: 'רונה לוי', email: 'rona@example.org', role: 'SOCIAL_WORKER' }), null);
    const token = tokenOf(created.activationLink);
    expect(created.activationLink.startsWith('https://crm.example.org/activate/')).toBe(true);
    const url = `/api/auth/activate/${token}`;
    for (const password of ['short', 'aaaaaaaaaaaaaa', 'password123456', 'rona-rona-9876-xyz'])
      expect((await request(app).post(`${url}/password`).send({ password })).status, password).toBe(400);
    const step1 = await request(app).post(`${url}/password`).send({ password: PASSWORD });
    expect((await request(app).post(`${url}/confirm`).send({ code: '000000' })).status).toBe(400);
    expect((await loginWith('rona@example.org', PASSWORD, totpAt(step1.body.secret, totpStep()))).status).toBe(401); // עדיין לא הופעל
    const done = await request(app).post(`${url}/confirm`).send({ code: totpAt(step1.body.secret, totpStep()) });
    expect(done.body.recoveryCodes).toHaveLength(8);
    expect((await request(app).get(url)).status).toBe(404);
    // במסד אין סיסמה, סוד או קוד שחזור גלויים
    const row = JSON.stringify(await prisma.appUser.findFirstOrThrow({ where: { email: 'rona@example.org' } }));
    for (const secret of [PASSWORD, step1.body.secret, done.body.recoveryCodes[0], token]) expect(row).not.toContain(secret);
  });

  it('קישור שפג תוקפו לא עובד', async () => {
    const created = await accounts.createAccount({ name: 'דן כהן', email: 'dan@example.org', phone: null, role: 'NURSE' }, null);
    await prisma.appUser.updateMany({ data: { inviteExpiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).get(`/api/auth/activate/${tokenOf(created.activationLink)}`)).status).toBe(404);
  });

  it('אי אפשר ליצור משתמש בתפקיד ההדגמה', () => {
    expect(accounts.createUserSchema.safeParse({ name: 'xx', email: 'a@b.co', role: 'DEMO_ADMIN' }).success).toBe(false);
  });
});

describe('כניסה וסשנים', () => {
  it('עוגייה מוגנת; במסד נשמר רק hash; אותו קוד לא עובד פעמיים; קוד שחזור חד-פעמי', async () => {
    const u = await mkUser();
    const code = totpAt(u.secret, totpStep());
    const first = await loginWith(u.email, PASSWORD, code);
    expect(first.status).toBe(200);
    const raw = (first.headers['set-cookie'] as unknown as string[])[0];
    expect(raw).toMatch(/^crm_session=/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict']) expect(raw).toContain(flag);
    expect(raw).not.toContain('Expires=');
    const value = raw.split(';')[0].split('=')[1];
    expect(await prisma.session.count({ where: { id: value } })).toBe(0);
    expect((await loginWith(u.email, PASSWORD, code)).status).toBe(401);
    expect((await loginWith(u.email, PASSWORD, u.recovery[0])).status).toBe(200);
    expect((await loginWith(u.email, PASSWORD, u.recovery[0])).status).toBe(401);
  });

  it('אותה שגיאה לסיסמה שגויה ולמייל שלא קיים, ונעילה זהה אחרי 5 ניסיונות', async () => {
    const u = await mkUser();
    const wrongPassword = await loginWith(u.email, 'wrong-password-123', '123456');
    const noUser = await loginWith('ghost@example.org', 'wrong-password-123', '123456');
    expect([wrongPassword.status, noUser.status]).toEqual([401, 401]);
    expect(wrongPassword.body).toEqual(noUser.body);
    for (let i = 0; i < 4; i += 1) {
      await loginWith(u.email, 'wrong-password-123', '123456');
      await loginWith('ghost@example.org', 'wrong-password-123', '123456');
    }
    const locked = await loginWith(u.email, PASSWORD, totpAt(u.secret, totpStep()));
    expect(locked.status).toBe(429);
    expect((await loginWith('ghost@example.org', 'x-password-123456', '123456')).body).toEqual(locked.body);
    accounts.resetLoginFailures(); // גם אחרי הפעלה מחדש של השרת, הנעילה נשמרת במסד
    expect((await loginWith(u.email, PASSWORD, totpAt(u.secret, totpStep()))).status).toBe(429);
  });

  it('ניתוק אחרי חוסר פעילות, אחרי משך מרבי ובהתנתקות', async () => {
    const u = await mkUser();
    const a = await login(u);
    expect((await get('/api/members', a.cookie)).status).toBe(200);
    await prisma.session.updateMany({ data: { lastSeenAt: new Date(Date.now() - 31 * 60_000) } });
    expect((await get('/api/members', a.cookie)).status).toBe(401);
    const b = await login(u, 1);
    await prisma.session.updateMany({ where: { revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await get('/api/members', b.cookie)).status).toBe(401);
    const c = await loginWith(u.email, PASSWORD, u.recovery[1]);
    const cookie = (c.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect((await get('/api/members', cookie)).status).toBe(401);
  });

  it('הגבלת קצב על ניסיונות כניסה', async () => {
    let last = 0;
    for (let i = 0; i < 22; i += 1) last = (await loginWith(`a${i}@example.org`, 'x', '123456')).status;
    expect(last).toBe(429);
  });

  it('החלפת סיסמה מנתקת סשנים אחרים', async () => {
    const u = await mkUser();
    const a = await login(u);
    const b = await login(u, 1);
    const change = (current: string, next: string) => request(app).post('/api/auth/password').set('Cookie', b.cookie).send({ current, next });
    expect((await change('wrong', 'Another-Strong-Pass-5')).status).toBe(400);
    expect((await change(PASSWORD, 'Another-Strong-Pass-5')).status).toBe(200);
    expect((await get('/api/members', a.cookie)).status).toBe(401);
    expect((await get('/api/members', b.cookie)).status).toBe(200);
  });
});

describe('ניהול משתמשים', () => {
  it('רק מנהל; השבתה ושינוי תפקיד מנתקים מיד; מנהל לא משנה את עצמו; תמיד נשאר מנהל', async () => {
    const admin = await mkUser();
    const worker = await mkUser('LEAD_SOCIAL_WORKER', 'lead@example.org', 'עו"סית בדיקה');
    const a = await login(admin);
    const w = await login(worker);
    for (const path of ['/api/users', '/api/access-log']) {
      expect((await get(path, w.cookie)).status, path).toBe(403);
      expect((await get(path, a.cookie)).status, path).toBe(200);
    }
    expect((await request(app).post('/api/users').set('Cookie', w.cookie).send({ name: 'פורץ', email: 'x@example.org', role: 'GENERAL_MANAGER' })).status).toBe(403);
    const patch = (id: number, body: object) => request(app).patch(`/api/users/${id}`).set('Cookie', a.cookie).send(body);
    expect((await patch(admin.id, { role: 'SOCIAL_WORKER' })).body.error.code).toBe('SELF_CHANGE');
    expect((await patch(worker.id, { role: 'DEMO_ADMIN' })).status).toBe(400);
    expect((await patch(worker.id, { role: 'NURSE' })).status).toBe(200);
    expect((await get('/api/members', w.cookie)).status).toBe(401);
    await patch(worker.id, { active: false });
    expect((await loginWith(worker.email, PASSWORD, totpAt(worker.secret, totpStep() + 1))).status).toBe(401);
    await expect(accounts.updateAccount(admin.id, { active: false }, { id: 999, name: 'x', role: 'GENERAL_MANAGER' })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    const users = (await get('/api/users', a.cookie)).body;
    expect(JSON.stringify(users)).not.toMatch(/passwordHash|totpSecret|recoveryCodes|inviteTokenHash/);
  });

  it('איפוס מבטל את הסיסמה ואת הסשנים ומחזיר קישור חדש', async () => {
    const admin = await mkUser();
    const worker = await mkUser('NURSE', 'nurse@example.org', 'אחות בדיקה');
    const a = await login(admin);
    const w = await login(worker);
    const reset = await request(app).post(`/api/users/${worker.id}/invite`).set('Cookie', a.cookie);
    expect(reset.body.activationLink).toContain('/activate/');
    expect((await get('/api/members', w.cookie)).status).toBe(401);
    expect((await loginWith(worker.email, PASSWORD, totpAt(worker.secret, totpStep() + 1))).status).toBe(401);
  });
});

describe('יומן גישה', () => {
  it('נרשמים כניסה, גישה, דחייה ושינויים, בלי סיסמאות ובלי טוקנים', async () => {
    const admin = await mkUser();
    const nurse = await mkUser('NURSE', 'nurse@example.org', 'אחות בדיקה');
    const n = await login(nurse);
    await get('/api/treatments', n.cookie); // אין לאחות גישה לשפ"ח
    await request(app).get('/api/members/1?token=secret-in-query').set('Cookie', n.cookie);
    await request(app).get('/api/public/rsvp/SUPER-SECRET-TOKEN-123456');
    await loginWith(admin.email, 'wrong-password-123', '123456');
    await flushAccessLog();
    const rows = await prisma.accessLog.findMany();
    expect(rows.find((r) => r.path === '/api/treatments')).toMatchObject({ userName: 'אחות בדיקה', status: 403, method: 'GET' });
    expect(rows.find((r) => r.path === '/api/members/1')).toBeDefined();
    expect(rows.some((r) => r.path === '/api/public/rsvp/:token')).toBe(true);
    expect(rows.map((r) => r.event)).toEqual(expect.arrayContaining(['USER_CREATED', 'ACTIVATED', 'LOGIN', 'LOGIN_FAILED']));
    const dump = JSON.stringify(rows);
    for (const secret of [PASSWORD, 'wrong-password-123', 'secret-in-query', 'SUPER-SECRET-TOKEN-123456', nurse.token, n.cookie.split('=')[1]]) expect(dump, secret).not.toContain(secret);
    const a = await login(admin);
    const denied = (await get('/api/access-log?onlyDenied=true', a.cookie)).body;
    expect(denied.items.every((r: { status: number | null; event: string | null }) => [401, 403, 429].includes(r.status!) || r.event === 'LOGIN_FAILED')).toBe(true);
  });
});
