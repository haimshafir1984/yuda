import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { flushAccessLog } from '../src/auth/accessLog';
import * as accounts from '../src/auth/accountService';
import { totpAt, totpStep } from '../src/auth/crypto';
import { assignableNames, ensureDefaultUsers, pickAssignee } from '../src/auth/users';
import { prisma } from '../src/db';
import { loginLimiter } from '../src/routes/auth';
import { resetDb } from './helpers';

/** כמה תפקידים לאדם אחד: בחירה, מעבר, והרשאות לפי התפקיד הפעיל בלבד */
const saved = { ...process.env };
const restore = () => {
  for (const k of ['AUTH_MODE', 'APP_SECRET', 'PUBLIC_BASE_URL', 'AUTH_DISABLED']) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
};
afterAll(async () => {
  restore();
  await prisma.$disconnect();
});

const mkDemo = (name: string, role: string, extra: string[] = []) =>
  prisma.appUser.create({ data: { name, role, extraRoles: { create: extra.map((r) => ({ role: r })) } } });
const cookiesOf = (res: request.Response) => ((res.headers['set-cookie'] as unknown as string[]) ?? []).map((c) => c.split(';')[0]).filter((c) => !c.endsWith('='));

describe('הדגמה: כמה תפקידים', () => {
  const app = () => createApp();
  beforeEach(async () => {
    restore();
    process.env.AUTH_DISABLED = '0';
    await resetDb();
    loginLimiter.reset();
  });

  it('תפקיד אחד נכנס ישר איתו', async () => {
    const u = await mkDemo('יחידה', 'SOCIAL_WORKER');
    const login = await request(app()).post('/api/auth/login').send({ userId: u.id }).expect(200);
    expect(login.body).toMatchObject({ roleRequired: false, user: { role: 'SOCIAL_WORKER' } });
    expect(login.body.user.roles).toHaveLength(1);
    await request(app()).get('/api/service-requests').set('x-demo-user', String(u.id)).expect(200);
  });

  it('עד שבוחרים אין גישה לשום אזור, גם לא לאזור שמותר בשני התפקידים', async () => {
    const u = await mkDemo('כפולה', 'SOCIAL_WORKER', ['INTAKE_COORDINATOR']);
    const api = app();
    const login = await request(api).post('/api/auth/login').send({ userId: u.id }).expect(200);
    expect(login.body).toMatchObject({ roleRequired: true, permissions: null, user: { role: '' } });
    for (const path of ['/api/members', '/api/workshops', '/api/service-requests', '/api/intake/candidates', '/api/users']) {
      const r = await request(api).get(path).set('x-demo-user', String(u.id)).expect(403);
      expect(r.body.error.code).toBe('ROLE_REQUIRED');
    }
  });

  it('ההרשאות הן של התפקיד הפעיל בלבד, ולא חיבור של שניהם', async () => {
    const u = await mkDemo('כפולה', 'SOCIAL_WORKER', ['INTAKE_COORDINATOR']);
    const api = app();
    const as = (role: string, path: string) => request(api).get(path).set('x-demo-user', String(u.id)).set('x-demo-role', role);
    await as('SOCIAL_WORKER', '/api/treatments').expect(200);
    await as('SOCIAL_WORKER', '/api/intake/candidates').expect(403);
    await as('INTAKE_COORDINATOR', '/api/intake/candidates').expect(200);
    await as('INTAKE_COORDINATOR', '/api/treatments').expect(403);
    await as('INTAKE_COORDINATOR', '/api/service-requests').expect(403);
  });

  it('אי אפשר לבחור תפקיד שלא שייך למשתמש', async () => {
    const u = await mkDemo('כפולה', 'SOCIAL_WORKER', ['INTAKE_COORDINATOR']);
    const api = app();
    const cookie = `crm_user=${u.id}`;
    await request(api).post('/api/auth/role').set('Cookie', cookie).send({ role: 'GENERAL_MANAGER' }).expect(403);
    await request(api).post('/api/auth/role').set('Cookie', cookie).send({ role: 'DEMO_ADMIN' }).expect(403);
    await request(api).post('/api/auth/role').send({ role: 'SOCIAL_WORKER' }).expect(401);
    // גם עוגייה או כותרת שנכתבו ביד לא עוזרות
    for (const forged of [`${cookie}; crm_role=${u.id}:GENERAL_MANAGER`, `${cookie}; crm_role=${u.id + 1}:SOCIAL_WORKER`]) {
      await request(api).get('/api/members').set('Cookie', forged).expect(403);
    }
    await request(api).get('/api/members').set('x-demo-user', String(u.id)).set('x-demo-role', 'GENERAL_MANAGER').expect(403);
  });

  it('בחירה ומעבר בין התפקידים, וכניסה מחדש מתחילה בלי בחירה', async () => {
    const u = await mkDemo('כפולה', 'SOCIAL_WORKER', ['INTAKE_COORDINATOR']);
    const api = app();
    const first = await request(api).post('/api/auth/role').set('Cookie', `crm_user=${u.id}`).send({ role: 'INTAKE_COORDINATOR' }).expect(200);
    expect(first.body).toMatchObject({ roleRequired: false, user: { role: 'INTAKE_COORDINATOR' } });
    const cookie = `crm_user=${u.id}; ${cookiesOf(first).join('; ')}`;
    await request(api).get('/api/intake/candidates').set('Cookie', cookie).expect(200);
    expect((await request(api).get('/api/auth/me').set('Cookie', cookie)).body.user.role).toBe('INTAKE_COORDINATOR');
    const again = await request(api).post('/api/auth/login').set('Cookie', cookie).send({ userId: u.id }).expect(200);
    expect(again.body.roleRequired).toBe(true);
    expect((again.headers['set-cookie'] as unknown as string[]).some((c) => c.startsWith('crm_role=;'))).toBe(true);
  });

  it('תפקיד שהוסר מפסיק לעבוד מיד, גם אם הוא שנבחר', async () => {
    const u = await mkDemo('כפולה', 'SOCIAL_WORKER', ['INTAKE_COORDINATOR']);
    const api = app();
    const as = () => request(api).get('/api/intake/candidates').set('x-demo-user', String(u.id)).set('x-demo-role', 'INTAKE_COORDINATOR');
    await as().expect(200);
    await prisma.userRole.deleteMany({ where: { userId: u.id } });
    await as().expect(403); // נשאר תפקיד אחד, והוא הפעיל: אין לו גישה לקבלה
  });

  it('רשימות השיוך כוללות גם את מי שזה תפקיד נוסף שלו, בלי להתבלבל בין שמות תפקידים דומים', async () => {
    await mkDemo('ראשית', 'LEAD_SOCIAL_WORKER');
    await mkDemo('זהות ומגשר', 'IDENTITY_COORDINATOR', ['MEDIATOR']);
    await mkDemo('ראשית נוספת', 'WORKSHOP_MANAGER', ['LEAD_SOCIAL_WORKER']);
    expect(await assignableNames(['MEDIATOR'])).toEqual(['זהות ומגשר']);
    expect(await assignableNames(['SOCIAL_WORKER'])).toEqual([]);
    expect(await pickAssignee('FAMILY_MEDIATION', null)).toBe('זהות ומגשר');
    expect(await pickAssignee('SUPPORT', null)).toBe('ראשית');
  });

  it('בהדגמה יש משתמש עם שני תפקידים, והרצה חוזרת לא משכפלת', async () => {
    await ensureDefaultUsers();
    await ensureDefaultUsers();
    const multi = await prisma.appUser.findMany({ where: { extraRoles: { some: {} } }, include: { extraRoles: true } });
    expect(multi).toHaveLength(1);
    expect(multi[0].extraRoles.map((r) => r.role)).toEqual(['MEDIATOR']);
    const list = (await request(app()).get('/api/auth/demo-users').expect(200)).body;
    expect(list.find((x: { id: number }) => x.id === multi[0].id).roleLabel).toContain(',');
  });
});

describe('כניסה אמיתית: כמה תפקידים', () => {
  const PASSWORD = 'Gamal-Yarok-77-Tlat';
  let app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    Object.assign(process.env, { AUTH_MODE: 'real', APP_SECRET: 'test-only-secret-test-only-secret-1234', PUBLIC_BASE_URL: 'https://crm.example.org', AUTH_DISABLED: '1' });
    app = createApp();
    await flushAccessLog();
    await resetDb();
    accounts.resetLoginFailures();
    loginLimiter.reset();
  });

  const mkUser = async (role: string, extraRoles: string[], email: string, name: string) => {
    const created = await accounts.createAccount(accounts.createUserSchema.parse({ name, email, role, extraRoles }), null);
    const token = created.activationLink.split('/activate/')[1];
    const secret = (await request(app).post(`/api/auth/activate/${token}/password`).send({ password: PASSWORD }).expect(200)).body.secret as string;
    await request(app).post(`/api/auth/activate/${token}/confirm`).send({ code: totpAt(secret, totpStep() - 1) }).expect(200);
    return { id: created.user.id, email, secret };
  };
  const login = async (u: { email: string; secret: string }, offset = 0) => {
    const r = await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD, code: totpAt(u.secret, totpStep() + offset) }).expect(200);
    return { body: r.body, cookie: cookiesOf(r)[0] };
  };

  it('אחרי כניסה בוחרים תפקיד, והבחירה שייכת לסשן בלבד', async () => {
    const u = await mkUser('SOCIAL_WORKER', ['INTAKE_COORDINATOR', 'SOCIAL_WORKER', 'INTAKE_COORDINATOR'], 'two@example.org', 'שני תפקידים');
    const a = await login(u);
    expect(a.body.roleRequired).toBe(true);
    expect(a.body.user.roles.map((r: { role: string }) => r.role)).toEqual(['SOCIAL_WORKER', 'INTAKE_COORDINATOR']);
    expect((await request(app).get('/api/members').set('Cookie', a.cookie).expect(403)).body.error.code).toBe('ROLE_REQUIRED');

    // בלי מקור תואם אי אפשר להחליף תפקיד מאתר אחר
    await request(app).post('/api/auth/role').set('Cookie', a.cookie).set('Origin', 'https://evil.example.com').send({ role: 'SOCIAL_WORKER' }).expect(403);
    await request(app).post('/api/auth/role').set('Cookie', a.cookie).send({ role: 'GENERAL_MANAGER' }).expect(403);
    await request(app).post('/api/auth/role').set('Cookie', a.cookie).send({ role: 'SOCIAL_WORKER' }).expect(200);
    await request(app).get('/api/treatments').set('Cookie', a.cookie).expect(200);
    await request(app).get('/api/intake/candidates').set('Cookie', a.cookie).expect(403);
    // כותרות ועוגיות של ההדגמה לא משנות את התפקיד במצב אמיתי
    await request(app).get('/api/intake/candidates').set('Cookie', `${a.cookie}; crm_role=${u.id}:INTAKE_COORDINATOR`).set('x-demo-role', 'INTAKE_COORDINATOR').expect(403);

    const b = await login(u, 1);
    expect(b.body.roleRequired).toBe(true);
    await request(app).get('/api/treatments').set('Cookie', a.cookie).expect(200); // הסשן הראשון לא השתנה

    await flushAccessLog();
    expect(await prisma.accessLog.count({ where: { event: 'ROLE_SELECTED', userId: u.id, role: 'SOCIAL_WORKER' } })).toBe(1);
    expect(await prisma.accessLog.count({ where: { userId: u.id, path: '/api/treatments', role: 'SOCIAL_WORKER' } })).toBeGreaterThan(0);
  });

  it('שינוי רשימת התפקידים מנתק, ונרשם ביומן', async () => {
    const admin = await mkUser('GENERAL_MANAGER', [], 'admin@example.org', 'מנהלת');
    const u = await mkUser('SOCIAL_WORKER', [], 'one@example.org', 'עובדת');
    const adminSession = await login(admin);
    expect(adminSession.body.roleRequired).toBe(false);
    const session = await login(u);
    await request(app).get('/api/members').set('Cookie', session.cookie).expect(200);

    const updated = await request(app).patch(`/api/users/${u.id}`).set('Cookie', adminSession.cookie).send({ extraRoles: ['INTAKE_COORDINATOR'] }).expect(200);
    expect(updated.body.roles).toEqual(['SOCIAL_WORKER', 'INTAKE_COORDINATOR']);
    await request(app).get('/api/members').set('Cookie', session.cookie).expect(401);
    await flushAccessLog();
    expect(await prisma.accessLog.count({ where: { event: 'ROLE_CHANGED' } })).toBe(1);

    // תפקיד ההדגמה לא ניתן גם כתפקיד נוסף
    await request(app).patch(`/api/users/${u.id}`).set('Cookie', adminSession.cookie).send({ extraRoles: ['DEMO_ADMIN'] }).expect(400);
  });

  it('מנהל כתפקיד נוסף: ניהול משתמשים רק כשהוא הפעיל, והמנהל האחרון מוגן', async () => {
    const u = await mkUser('SOCIAL_WORKER', ['GENERAL_MANAGER'], 'both@example.org', 'מנהלת ועו"ס');
    const s = await login(u);
    await request(app).post('/api/auth/role').set('Cookie', s.cookie).send({ role: 'SOCIAL_WORKER' }).expect(200);
    await request(app).get('/api/users').set('Cookie', s.cookie).expect(403);
    await request(app).post('/api/auth/role').set('Cookie', s.cookie).send({ role: 'GENERAL_MANAGER' }).expect(200);
    await request(app).get('/api/users').set('Cookie', s.cookie).expect(200);
    await request(app).get('/api/treatments').set('Cookie', s.cookie).expect(403); // כמנהלת אין מידע סוציאלי

    // זה המנהל היחיד, אף שניהול הוא תפקיד נוסף שלו
    const actor = { id: u.id + 999, name: 'אחר', role: 'GENERAL_MANAGER' as const };
    await expect(accounts.updateAccount(u.id, { extraRoles: [] }, actor)).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    await expect(accounts.updateAccount(u.id, { active: false }, actor)).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    // שינוי תפקיד אחר, כשהניהול נשאר, מותר
    await expect(accounts.updateAccount(u.id, { role: 'NURSE' }, actor)).resolves.toMatchObject({ roles: ['NURSE', 'GENERAL_MANAGER'] });
  });
});
