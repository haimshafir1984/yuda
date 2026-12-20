import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

const app = createApp();
const NAMES = {
  manager: 'דוד ברוך', lead: 'אורית לביא', ronit: 'רונית כץ', shira: 'שירה אדלר', nurse: 'חוה גולן', mediator: 'אילן שדה', workshop: 'מיכל אורן', coordinator: 'אייל נחום',
  demo: 'צוות הדגמה', finance: 'רות אברמוב', identity: 'נועם זיו',
} as const;
type Who = keyof typeof NAMES;
let ids: Record<string, number> = {};
let seq = 0;

/** בקשה בשם משתמש הדגמה (כמו כניסה מהמסך) */
const as = (who: Who) => {
  const h = { 'x-demo-user': String(ids[NAMES[who]]) };
  return {
    get: (p: string) => request(app).get(p).set(h),
    post: (p: string, body: unknown = {}) => request(app).post(p).set(h).send(body as object),
    put: (p: string, body: unknown = {}) => request(app).put(p).set(h).send(body as object),
    patch: (p: string, body: unknown = {}) => request(app).patch(p).set(h).send(body as object),
  };
};

beforeAll(() => { process.env.AUTH_DISABLED = '0'; });
afterAll(() => { process.env.AUTH_DISABLED = '1'; });
beforeEach(async () => {
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.name, u.id]));
});

const mkMember = async () => {
  seq += 1;
  return (await as('manager').post('/api/members', { firstName: 'חבר', lastName: `הרשאה${seq}`, phone: `050-61000${String(seq).padStart(2, '0')}` })).body as { id: number; phone: string };
};
const mkRequest = async (type: string, assignee?: string) => {
  const m = await mkMember();
  const r = await as('lead').post('/api/service-requests', { memberId: m.id, type, subject: `פנייה ${++seq}`, assignee });
  expect(r.status).toBe(201);
  return r.body as { id: number; assignee: string | null; memberId: number };
};

describe('כניסה בלי סיסמה', () => {
  it('בלי משתמש מקבלים 401, והרשימה הציבורית של משתמשי ההדגמה פתוחה', async () => {
    const res = await request(app).get('/api/members');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    const users = await request(app).get('/api/auth/demo-users');
    expect(users.status).toBe(200);
    expect(users.body).toHaveLength(13);
    expect(users.body.find((u: { name: string }) => u.name === NAMES.ronit).roleLabel).toBe('עו"סית');
    expect((await request(app).get('/api/health')).status).toBe(200);
  });

  it('כניסה עם cookie, מי אני, והתנתקות', async () => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ userId: 99999 })).status).toBe(404);
    const login = await agent.post('/api/auth/login').send({ userId: ids[NAMES.nurse] });
    expect(login.body.user).toMatchObject({ name: NAMES.nurse, role: 'NURSE', roleLabel: 'אחות' });
    expect(login.body.permissions).toMatchObject({ members: 1, workshops: 0, requests: 2 });
    expect((await agent.get('/api/members')).status).toBe(200);
    expect((await agent.get('/api/auth/me')).body.user.name).toBe(NAMES.nurse);
    await agent.post('/api/auth/logout');
    expect((await agent.get('/api/members')).status).toBe(401);
    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });

  it('הרשמה ציבורית ודף החבר לא דורשים משתמש', async () => {
    expect((await request(app).get('/api/public/workshops/1')).status).toBe(404); // לא נחסם ב-401
    expect((await request(app).post('/api/me/lookup').send({ phone: '0500000000' })).status).toBe(404);
  });

  it('ensureDefaultUsers בטוח להרצה חוזרת', async () => {
    expect(await ensureDefaultUsers()).toBe(0);
    expect(await prisma.appUser.count()).toBe(13);
  });
});

describe('מטריצת הרשאות לפי תפקיד', () => {
  const GET_PATHS = { members: '/api/members', workshops: '/api/workshops', treatments: '/api/treatments', requests: '/api/service-requests', socialWork: '/api/social-work/processes' } as const;
  // צפייה: 200 או 403, לפי המטריצה שאושרה
  const EXPECT_VIEW: Record<Who, Record<keyof typeof GET_PATHS, boolean>> = {
    demo: { members: true, workshops: true, treatments: true, requests: true, socialWork: true },
    // המנהל הכללי ורכזי התחומים לא רואים מידע סוציאלי אישי
    manager: { members: true, workshops: true, treatments: false, requests: false, socialWork: false },
    finance: { members: false, workshops: true, treatments: false, requests: false, socialWork: false },
    identity: { members: true, workshops: true, treatments: false, requests: false, socialWork: false },
    lead: { members: true, workshops: true, treatments: true, requests: true, socialWork: true },
    ronit: { members: true, workshops: true, treatments: true, requests: true, socialWork: true },
    shira: { members: true, workshops: true, treatments: true, requests: true, socialWork: true },
    nurse: { members: true, workshops: false, treatments: false, requests: true, socialWork: false },
    mediator: { members: true, workshops: true, treatments: false, requests: true, socialWork: false },
    workshop: { members: true, workshops: true, treatments: false, requests: false, socialWork: false },
    coordinator: { members: true, workshops: true, treatments: false, requests: false, socialWork: false },
  };

  for (const who of Object.keys(EXPECT_VIEW) as Who[]) {
    it(`צפייה: ${NAMES[who]}`, async () => {
      for (const [area, path] of Object.entries(GET_PATHS)) {
        const res = await as(who).get(path);
        expect(res.status, `${who} ${area}`).toBe(EXPECT_VIEW[who][area as keyof typeof GET_PATHS] ? 200 : 403);
        if (res.status === 403) expect(res.body.error.code).toBe('FORBIDDEN');
      }
    });
  }

  it('עריכה: יצירת חבר, סדנה וניהול מטפלים', async () => {
    const member = (who: Who) => as(who).post('/api/members', { firstName: 'א', lastName: 'ב', phone: `052-62${String(++seq).padStart(5, '0')}` });
    const workshop = (who: Who) => as(who).post('/api/workshops', { kind: 'WORKSHOP', name: `סדנה ${++seq}` });
    const therapist = (who: Who) => as(who).post('/api/therapists', { fullName: `מטפל ${++seq}`, type: 'PRIVATE', pricePerSession: 100 });

    // יצירת חבר (חברים: עריכה)
    for (const who of ['manager', 'lead', 'ronit', 'workshop', 'identity', 'mediator'] as Who[]) expect((await member(who)).status, who).toBe(201);
    for (const who of ['nurse', 'coordinator', 'finance'] as Who[]) expect((await member(who)).status, who).toBe(403);
    // סדנה: רכז סדנה ספציפית לא יוצר פעילויות חדשות
    for (const who of ['manager', 'workshop', 'identity'] as Who[]) expect((await workshop(who)).status, who).toBe(201);
    for (const who of ['lead', 'ronit', 'coordinator'] as Who[]) expect((await workshop(who)).status, who).toBe(403);
    // ניהול מטפלים דורש הרשאת ניהול בשפ"ח
    expect((await therapist('lead')).status).toBe(201);
    expect((await therapist('manager')).status).toBe(403); // שפ"ח הוא מידע סוציאלי
    expect((await therapist('ronit')).status).toBe(403);
    expect((await therapist('ronit')).body.error.message).toContain('ניהול');
  });
});

describe('עו"סית רואה ופועלת גם על רשומות של אחרות (לפי האפיון)', () => {
  it('פניות: עו"סית רגילה פועלת גם על פנייה של עו"סית אחרת, והמנהל הכללי חסום', async () => {
    const hers = await mkRequest('SUPPORT', NAMES.shira);
    const free = await mkRequest('RIGHTS'); // ללא אחראי: נשארת לא משויכת (שיוך אוטומטי רק לבריאות וגישור)
    expect(free.assignee ?? null).toBeNull();
    expect((await as('ronit').post(`/api/service-requests/${hers.id}/notes`, { text: 'המשך טיפול' })).status).toBe(201);
    expect((await as('manager').get(`/api/service-requests/${hers.id}`)).status).toBe(403);

    // גם עו"סית שפותחת פנייה בלי לבחור אחראי: לא משויכת אוטומטית
    const m = await mkMember();
    const created = await as('shira').post('/api/service-requests', { memberId: m.id, type: 'SUPPORT', subject: 'נפתחה על ידי עו"סית' });
    expect(created.body.assignee ?? null).toBeNull();
  });

  it('שפ"ח: עו"סית פועלת גם על טיפול של אחרת, ואישור תשלום נשאר לניהול בלבד', async () => {
    const m = await mkMember();
    const th = (await as('lead').post('/api/therapists', { fullName: 'מטפל', type: 'PRIVATE', pricePerSession: 100 })).body;
    const t = (await as('lead').post('/api/treatments', { memberId: m.id, approvedSessions: 10, copayPerSession: 0, socialWorker: NAMES.ronit, yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
    await as('ronit').post(`/api/treatments/${t.id}/sign-demo`);
    expect((await as('shira').post(`/api/treatments/${t.id}/notes`, { description: 'x' })).status).toBe(201);
    const rep = await as('shira').post(`/api/treatments/${t.id}/reports`, { therapistId: th.id, year: 2026, month: 5, sessionsHeld: 2, paidCancellations: 0 });
    expect(rep.status).toBe(201);
    expect((await as('shira').post(`/api/treatment-reports/${rep.body.id}/approve`)).status).toBe(200);
    expect((await as('ronit').patch(`/api/treatment-reports/${rep.body.id}/payment`, { copayPaymentStatus: 'PAID' })).status).toBe(403);
    expect((await as('lead').patch(`/api/treatment-reports/${rep.body.id}/payment`, { copayPaymentStatus: 'PAID' })).status).toBe(200);
  });
});

describe('מידע סוציאלי מוסתר ממי שאינו בצוות הסוציאלי', () => {
  it('המנהל הכללי לא רואה תלונות, הערות עו"ס, גישור ותכניות; ופרטי הרחקה שהגיעו מתלונה מוסתרים', async () => {
    const m = await mkMember();
    for (const path of ['/api/complaints', '/api/mediations', '/api/plans', '/api/consultations', `/api/members/${m.id}/notes`, `/api/members/${m.id}/care`, `/api/members/${m.id}/treatments`]) {
      expect((await as('manager').get(path)).status, path).toBe(403);
    }
    const c = (await as('lead').post('/api/complaints', { complainantType: 'STAFF', complainantName: NAMES.ronit, subjectMemberId: m.id, text: 'תוכן רגיש' })).body;
    expect((await as('lead').post(`/api/complaints/${c.id}/action`, { action: 'REMOVAL_PERMANENT' })).status).toBe(200);
    const seenByManager = (await as('manager').get(`/api/members/${m.id}/removals`)).body;
    expect(JSON.stringify(seenByManager)).not.toContain('תוכן רגיש');
    expect(seenByManager[0].kind).toBe('PERMANENT');
    expect(JSON.stringify((await as('lead').get(`/api/members/${m.id}/removals`)).body)).toContain('תוכן רגיש');
  });
});

describe('רכז של סדנה / אירוע ספציפי', () => {
  it('רואה ופועל רק בפעילות שלו, ומתוך החברים רק שם וטלפון', async () => {
    const m = await mkMember();
    const mk = async (name: string) => (await as('manager').post('/api/workshops', { kind: 'WORKSHOP', name, startDate: addDays(todayDateOnly(), 9) })).body as { id: number };
    const mine = await mk('הפעילות שלי');
    const other = await mk('פעילות אחרת');
    expect((await as('manager').put(`/api/workshops/${mine.id}`, { coordinatorId: ids[NAMES.coordinator] })).status).toBe(200);

    const list = (await as('coordinator').get('/api/workshops')).body as { id: number }[];
    expect(list.map((w) => w.id)).toEqual([mine.id]);
    expect((await as('coordinator').get(`/api/workshops/${mine.id}`)).status).toBe(200);
    expect((await as('coordinator').get(`/api/workshops/${other.id}`)).status).toBe(403);
    expect((await as('coordinator').post(`/api/workshops/${mine.id}/registrations`, { memberId: m.id })).status).toBe(201);
    expect((await as('coordinator').post(`/api/workshops/${other.id}/registrations`, { memberId: m.id })).status).toBe(403);

    const one = (await as('coordinator').get(`/api/members/${m.id}`)).body;
    expect(Object.keys(one).sort()).toEqual(['firstName', 'fullName', 'id', 'lastName', 'phone']);
    const rows = (await as('coordinator').get('/api/members')).body.items as object[];
    expect(Object.keys(rows[0]).sort()).toEqual(['firstName', 'fullName', 'id', 'lastName', 'phone']);
    expect((await as('coordinator').get(`/api/members/${m.id}/activity`)).status).toBe(403);
  });
});

describe('אחות ומגשר: רק הקטגוריה שלהם', () => {
  it('רשימות, כרטיסים ויצירה מוגבלים לקטגוריה, ושיוך אוטומטי לפי קטגוריה', async () => {
    const health = await mkRequest('HEALTH');
    const mediation = await mkRequest('FAMILY_MEDIATION');
    const support = await mkRequest('SUPPORT');
    expect(health.assignee).toBe(NAMES.nurse);
    expect(mediation.assignee).toBe(NAMES.mediator);
    expect(support.assignee ?? null).toBeNull(); // פנייה כללית: לא משויכת (הערת המאפיינת)

    const nurseList = (await as('nurse').get('/api/service-requests')).body as { id: number; type: string }[];
    expect(nurseList.map((r) => r.type)).toEqual(['HEALTH']);
    const mediatorList = (await as('mediator').get('/api/service-requests')).body as { type: string }[];
    expect(mediatorList.map((r) => r.type)).toEqual(['FAMILY_MEDIATION']);
    expect((await as('lead').get('/api/service-requests')).body).toHaveLength(3);

    expect((await as('nurse').get(`/api/service-requests/${health.id}`)).status).toBe(200);
    expect((await as('nurse').get(`/api/service-requests/${support.id}`)).status).toBe(403);
    expect((await as('nurse').post(`/api/service-requests/${support.id}/notes`, { text: 'x' })).status).toBe(403);
    expect((await as('nurse').post(`/api/service-requests/${health.id}/notes`, { text: 'ייעוץ' })).status).toBe(201);

    const m = await mkMember();
    expect((await as('nurse').post('/api/service-requests', { memberId: m.id, type: 'SUPPORT', subject: 'לא שלי' })).status).toBe(403);
    expect((await as('nurse').post('/api/service-requests', { memberId: m.id, type: 'HEALTH', subject: 'שלי' })).status).toBe(201);
    // פניות החבר בכרטיסו מסוננות גם הן
    expect(((await as('mediator').get(`/api/members/${mediation.memberId}/service-requests`)).body as unknown[]).length).toBe(1);
    expect(((await as('mediator').get(`/api/members/${support.memberId}/service-requests`)).body as unknown[]).length).toBe(0);
    // אחות אינה רואה שפ"ח וליווי של החבר
    expect((await as('nurse').get(`/api/members/${support.memberId}/treatments`)).status).toBe(403);
    expect((await as('nurse').get(`/api/members/${support.memberId}/social-work`)).status).toBe(403);
  });
});

describe('רישום מבצע הפעולה ורשימות עובדים', () => {
  it('היסטוריות והערות נרשמות על שם המשתמש המחובר', async () => {
    const req = await mkRequest('SUPPORT', NAMES.ronit);
    await as('ronit').post(`/api/service-requests/${req.id}/status`, { status: 'REVIEW' });
    const events = (await as('ronit').get(`/api/service-requests/${req.id}/events`)).body as { type: string; performedBy: string | null }[];
    expect(events.find((e) => e.type === 'STATUS_CHANGE')!.performedBy).toBe(NAMES.ronit);
    expect(events.find((e) => e.type === 'CREATED')!.performedBy).toBe(NAMES.lead);

    const notes = (await as('lead').post(`/api/members/${req.memberId}/notes`, { text: 'הערה בכרטיס' })).body as { author: string }[];
    expect(notes[0].author).toBe(NAMES.lead);
  });

  it('רשימות השיוך מגיעות מהמשתמשים', async () => {
    const staff = (await as('ronit').get('/api/service-meta')).body.staff as string[];
    expect(staff).toEqual([NAMES.lead, NAMES.ronit, NAMES.shira, NAMES.nurse, NAMES.mediator, 'גלית רון']); // מגשרת בתפקיד נוסף
    const sw = (await as('ronit').get('/api/treatment-meta')).body.socialWorkers as string[];
    expect(sw).toEqual([NAMES.lead, NAMES.ronit, NAMES.shira]);
    // גם מנהל סדנאות (בלי הרשאה לפניות) יכול לקבל את הרשימה לצורך התצוגה
    expect((await as('workshop').get('/api/service-meta')).status).toBe(200);
  });
});

describe('דף החבר "האירועים שאני רשום אליהם"', () => {
  it('צפייה בטלפון בלבד, וביטול דורש קוד חד-פעמי (בהדגמה מוצג על המסך)', async () => {
    const member = await mkMember();
    const other = await mkMember();
    const w = (await as('manager').post('/api/workshops', { kind: 'WORKSHOP', name: 'סדנה לדף החבר', format: 'SINGLE', startDate: addDays(todayDateOnly(), 10) })).body;
    const reg = (await as('manager').post(`/api/workshops/${w.id}/registrations`, { memberId: member.id })).body;
    const otherReg = (await as('manager').post(`/api/workshops/${w.id}/registrations`, { memberId: other.id })).body;

    expect((await request(app).post('/api/me/lookup').send({ phone: '0509999999' })).status).toBe(404);
    const view = await request(app).post('/api/me/lookup').send({ phone: member.phone });
    expect(view.status).toBe(200);
    expect(view.body.events.map((e: { name: string }) => e.name)).toEqual(['סדנה לדף החבר']);
    expect(JSON.stringify(view.body)).not.toContain(other.phone);

    expect((await request(app).post('/api/me/cancel').send({ phone: member.phone, registrationId: reg.id, code: '000000' })).status).toBe(403);
    expect((await request(app).post('/api/me/cancel').send({ phone: member.phone, registrationId: otherReg.id, code: view.body.demoCode })).status).toBe(404); // לא של החבר
    const cancelled = await request(app).post('/api/me/cancel').send({ phone: member.phone, registrationId: reg.id, code: view.body.demoCode });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.events).toHaveLength(0);
    // הביטול נשמר כהיסטוריה (לא נמחק) וגלוי לצוות
    const regs = (await as('manager').get(`/api/workshops/${w.id}/registrations`).then((r) => r)).body as unknown[];
    expect(regs).toHaveLength(1);
  });
});
