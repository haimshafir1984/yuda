import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** הממשק שאתר העמותה פונה אליו */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1';
const PHONE = '050-7770200';
const savedEnv = { key: process.env.SITE_API_KEY, mode: process.env.AUTH_MODE };

beforeEach(async () => {
  delete process.env.SITE_API_KEY;
  await resetDb();
  await ensureDefaultTemplates();
});
afterEach(() => {
  if (savedEnv.key === undefined) delete process.env.SITE_API_KEY; else process.env.SITE_API_KEY = savedEnv.key;
  if (savedEnv.mode === undefined) delete process.env.AUTH_MODE; else process.env.AUTH_MODE = savedEnv.mode;
});

const member = async (over: Record<string, unknown> = {}) =>
  (await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'מהאתר', phone: PHONE, ...over }).expect(201)).body;

async function activity(over: Record<string, unknown> = {}, publish = true) {
  const w = (await api().post('/api/workshops').send({ kind: 'EVENT', name: 'אירוע בדוי', startDate: addDays(todayDateOnly(), 7), startTime: '18:00', endTime: '20:00', ...over }).expect(201)).body;
  if (publish) await api().post(`/api/workshops/${w.id}/publish`).expect(200);
  return w.id as number;
}

describe('מפתח הגישה של האתר', () => {
  const KEY = 'k'.repeat(40);

  it('כשהוגדר מפתח: בלעדיו או עם מפתח שגוי 401, ואיתו עובר', async () => {
    process.env.SITE_API_KEY = KEY;
    await api().get(`${SITE}/activities`).expect(401);
    await api().get(`${SITE}/activities`).set('Authorization', `Bearer ${'x'.repeat(40)}`).expect(401);
    await api().get(`${SITE}/activities`).set('Authorization', `Bearer ${KEY}`).expect(200);
    await api().get(`${SITE}/activities`).set('x-api-key', KEY).expect(200);
  });

  it('מפתח קצר מ-32 תווים סוגר את הממשק', async () => {
    process.env.SITE_API_KEY = 'short';
    await api().get(`${SITE}/activities`).set('x-api-key', 'short').expect(503);
  });

  it('בשרת אמיתי בלי מפתח הממשק סגור', async () => {
    process.env.AUTH_MODE = 'real';
    await api().get(`${SITE}/activities`).expect(503);
  });

  it('בשרת אמיתי המפתח פותח רק את ממשק האתר, ולא את נתוני הצוות', async () => {
    process.env.AUTH_MODE = 'real';
    process.env.SITE_API_KEY = KEY;
    await api().get(`${SITE}/activities`).set('x-api-key', KEY).expect(200);
    await api().get('/api/members').set('x-api-key', KEY).set('Authorization', `Bearer ${KEY}`).expect(401);
    await api().get('/api/contact-messages').set('x-api-key', KEY).expect(401);
  });
});

describe('רשימת פעילויות לאתר', () => {
  const names = async (query = '') => (await api().get(`${SITE}/activities${query}`).expect(200)).body.items.map((a: { name: string }) => a.name);

  it('רק פעילויות מפורסמות, בלי טיוטות ואירועים פנימיים, לפי המועד הקרוב', async () => {
    await activity({ name: 'מאוחר', startDate: addDays(todayDateOnly(), 20) });
    await activity({ name: 'מוקדם', startDate: addDays(todayDateOnly(), 3) });
    await activity({ name: 'טיוטה' }, false);
    await activity({ name: 'פנימי', isInternal: true }, false);
    expect(await names()).toEqual(['מוקדם', 'מאוחר']);
  });

  it('מחזירה את השדות שהאתר צריך, בלי נתוני צוות', async () => {
    const id = await activity({ facilitator: 'מנחה בדויה', isHoliday: true });
    const item = (await api().get(`${SITE}/activities`).expect(200)).body.items[0];
    expect(item).toMatchObject({ id, kind: 'EVENT', name: 'אירוע בדוי', facilitator: 'מנחה בדויה', isHoliday: true, isBirthday: false, status: 'UPCOMING', registrationOpen: true, isPaid: false, nextSession: { date: addDays(todayDateOnly(), 7), startTime: '18:00', endTime: '20:00' } });
    for (const hidden of ['coordinatorId', 'summary', 'rejectMessage', 'registrations', 'isInternal']) expect(item).not.toHaveProperty(hidden);
  });

  it('סינון לפי סוג, חג וטווח תאריכים (ללוח החודשי)', async () => {
    await activity({ name: 'אירוע חג', isHoliday: true });
    await activity({ name: 'סדנה', kind: 'WORKSHOP', startDate: addDays(todayDateOnly(), 40) });
    expect(await names('?kind=WORKSHOP')).toEqual(['סדנה']);
    expect(await names('?holiday=1')).toEqual(['אירוע חג']);
    expect(await names(`?from=${addDays(todayDateOnly(), 30)}&to=${addDays(todayDateOnly(), 60)}`)).toEqual(['סדנה']);
    await api().get(`${SITE}/activities?from=nonsense`).expect(400);
  });

  it('פעילות בודדת: טיוטה ופנימית לא נמצאות', async () => {
    const draft = await activity({ name: 'טיוטה' }, false);
    const internal = await activity({ name: 'פנימי', isInternal: true }, false);
    const open = await activity();
    await api().get(`${SITE}/activities/${draft}`).expect(404);
    await api().get(`${SITE}/activities/${internal}`).expect(404);
    const body = (await api().get(`${SITE}/activities/${open}`).expect(200)).body;
    expect(body).toMatchObject({ id: open, questions: [], sessions: [{ date: addDays(todayDateOnly(), 7) }] });
  });
});

describe('רישום דרך האתר', () => {
  it('בדיקה ורישום, בלי ניסוח של הדגמה בהודעה', async () => {
    await member();
    const id = await activity();
    await api().post(`${SITE}/activities/${id}/check`).send({ phone: PHONE }).expect(200);
    const res = await api().post(`${SITE}/activities/${id}/register`).send({ phone: PHONE, answers: [] }).expect(201);
    expect(res.body.message).toContain('ההרשמה התקבלה');
    expect(res.body.message).not.toMatch(/הדגמ|POC/);
    expect((await api().post(`${SITE}/activities/${id}/check`).send({ phone: PHONE }).expect(409)).body.error.code).toBe('ALREADY_REGISTERED');
  });

  it('מי שאינו חבר מקבל קוד והודעה ייעודיים', async () => {
    const id = await activity();
    expect((await api().post(`${SITE}/activities/${id}/check`).send({ phone: '050-0000000' }).expect(404)).body.error.code).toBe('NOT_A_MEMBER');
  });

  it('אסמכתת תשלום מהאתר נשמרת על ההרשמה ומוצגת לצוות', async () => {
    await member();
    const id = await activity({ isPaid: true, price: 50 });
    await api().post(`${SITE}/activities/${id}/register`).send({ phone: PHONE, answers: [], payment: { reference: 'TX-123', amount: 50 } }).expect(201);
    const row = (await api().get(`/api/workshops/${id}/registrations`).expect(200)).body[0];
    expect(row.payment).toMatchObject({ reference: 'TX-123', amount: 50 });
  });

  it('אסמכתה לפעילות בחינם, או בלי מספר, נדחית ולא נוצרת הרשמה', async () => {
    await member();
    const free = await activity();
    await api().post(`${SITE}/activities/${free}/register`).send({ phone: PHONE, answers: [], payment: { reference: 'TX-1', amount: 10 } }).expect(400);
    await api().post(`${SITE}/activities/${free}/register`).send({ phone: PHONE, answers: [], payment: { reference: '', amount: 10 } }).expect(400);
    expect(await prisma.registration.count()).toBe(0);
  });

  it('בדפים הפנימיים אי אפשר לדווח על תשלום', async () => {
    await member();
    const id = await activity({ isPaid: true, price: 50 });
    await api().post(`/api/public/workshops/${id}/register`).send({ phone: PHONE, answers: [], payment: { reference: 'FAKE', amount: 50 } }).expect(201);
    expect((await prisma.registration.findFirstOrThrow()).paymentReference).toBeNull();
  });
});

describe('בקשת הצטרפות מהאתר', () => {
  it('מחזירה את אפשרויות הבחירה, ויוצרת כרטיס בלי לחשוף את תוצאת הסינון', async () => {
    const options = (await api().get(`${SITE}/join/options`).expect(200)).body;
    expect(options.howHeard.map((o: { value: string }) => o.value)).toEqual(['FRIEND', 'SOCIAL', 'ORGANIZATION', 'OTHER']);
    expect(options.maritalStatus.map((o: { value: string }) => o.value)).toEqual(['SINGLE', 'MARRIED', 'DIVORCED_NO_CHILDREN', 'DIVORCED_WITH_CHILDREN', 'OTHER']);
    expect(options.communities).toEqual(['ליטאית', 'חסידית', 'ספרדית', 'חב"ד', 'חוזרים בתשובה', 'אחר']);
    expect(options.required).toEqual(['firstName', 'lastName', 'birthDate', 'phone']);
    const res = await api().post(`${SITE}/join`).send({ firstName: 'בדוי', lastName: 'מצטרף', birthDate: '2012-01-01', phone: '0507770201' }).expect(201);
    expect(Object.keys(res.body).sort()).toEqual(['message', 'ok']);
    expect(await prisma.candidate.count()).toBe(1);
  });

  it('הערכים שבטופס האתר נשמרים: סטטוס משפחתי, קהילה ואיך שמעה', async () => {
    await api().post(`${SITE}/join`).send({ firstName: 'בדוי', lastName: 'גרוש', birthDate: '1999-01-01', phone: '0507770202', maritalStatus: 'DIVORCED_WITH_CHILDREN', community: 'חוזרים בתשובה', howHeard: 'ORGANIZATION' }).expect(201);
    await api().post(`${SITE}/join`).send({ firstName: 'בדוי', lastName: 'אחר', birthDate: '1999-01-01', phone: '0507770203', maritalStatus: 'OTHER' }).expect(201);
    const c = await prisma.candidate.findFirstOrThrow({ where: { lastName: 'גרוש' } });
    expect(c).toMatchObject({ maritalStatus: 'DIVORCED_WITH_CHILDREN', community: 'חוזרים בתשובה', howHeard: 'ORGANIZATION' });
    expect((await prisma.candidate.findFirstOrThrow({ where: { lastName: 'אחר' } })).maritalStatus).toBe('OTHER');
    await api().post(`${SITE}/join`).send({ firstName: 'בדוי', lastName: 'שגוי', birthDate: '1999-01-01', phone: '0507770204', maritalStatus: 'גרוש/ה + ילדים' }).expect(400);
  });

  it('שגיאות מוחזרות לפי שדה', async () => {
    const res = await api().post(`${SITE}/join`).send({ firstName: 'בדוי' }).expect(400);
    expect(res.body.error.details.fields).toHaveProperty('phone');
  });
});

describe('בקשת סיוע מהאתר', () => {
  const send = (category: string, over: Record<string, unknown> = {}) =>
    api().post(`${SITE}/aid-requests`).send({ phone: PHONE, category, description: 'תיאור בדוי של הצורך', ...over });

  it('נפתחת פנייה חדשה ממקור "אתר", ומשויכת לפי הקטגוריה', async () => {
    const m = await member();
    await prisma.appUser.create({ data: { name: 'אחות בדויה', role: 'NURSE' } });
    const res = await send('HEALTH').expect(201);
    expect(res.body).toEqual({ ok: true, message: 'הבקשה נקלטה, ניצור איתך קשר תוך עד שבוע' });
    const row = await prisma.serviceRequest.findFirstOrThrow();
    expect(row).toMatchObject({ memberId: m.id, type: 'HEALTH', source: 'WEBSITE', status: 'NEW', description: 'תיאור בדוי של הצורך', assignee: 'אחות בדויה' });
  });

  it('לבקשת הפנינג בירוקרטיה יש הודעה משלה', async () => {
    await member();
    expect((await send('BUREAUCRATIC').expect(201)).body.message).toBe('יופי, אנחנו שומרים את הפניה ונעדכן אותך כשיהיה מועד להפנינג.');
  });

  it('מי שאינו חבר, קטגוריה לא מוכרת או תיאור ריק נדחים', async () => {
    expect((await send('SUPPORT').expect(404)).body.error.code).toBe('NOT_A_MEMBER');
    await member();
    await send('OTHER').expect(400);
    await send('SUPPORT', { description: '  ' }).expect(400);
    expect(await prisma.serviceRequest.count()).toBe(0);
  });

  it('שליחה כפולה מיידית לא יוצרת שתי פניות', async () => {
    await member();
    await send('SUPPORT').expect(201);
    await send('SUPPORT').expect(201);
    expect(await prisma.serviceRequest.count()).toBe(1);
  });
});

describe('יצירת קשר', () => {
  const valid = { name: 'פונה בדוי', phone: '050-7770300', message: 'הודעה בדויה', consent: true };

  it('נשמרת בסטטוס "חדש", והצוות משנה סטטוס', async () => {
    await api().post(`${SITE}/contact`).send(valid).expect(201);
    const list = (await api().get('/api/contact-messages').expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'פונה בדוי', status: 'NEW', message: 'הודעה בדויה' });
    const updated = (await api().patch(`/api/contact-messages/${list[0].id}`).send({ status: 'HANDLED_EMAIL' }).expect(200)).body;
    expect(updated[0].status).toBe('HANDLED_EMAIL');
  });

  it('חובה: שם, הודעה, אישור, וטלפון או מייל', async () => {
    for (const bad of [{ ...valid, name: '' }, { ...valid, message: '' }, { ...valid, consent: false }, { name: 'א', message: 'ב', consent: true }, { ...valid, email: 'לא-מייל' }])
      await api().post(`${SITE}/contact`).send(bad).expect(400);
    await api().post(`${SITE}/contact`).send({ name: 'א', email: 'fake@example.com', message: 'ב', consent: true }).expect(201);
    expect(await prisma.contactMessage.count()).toBe(1);
  });

  it('שדה הפיתיון: מחזירים הצלחה ולא שומרים', async () => {
    await api().post(`${SITE}/contact`).send({ ...valid, website: 'spam' }).expect(201);
    expect(await prisma.contactMessage.count()).toBe(0);
  });
});

describe('בקרוב, הצבעות ורעיונות', () => {
  it('הצבעה ורעיון עם סוג ורצון להוביל', async () => {
    await member();
    const board = (await api().post('/api/proposals').send({ name: 'הצעה בדויה', published: true }).expect(201)).body;
    const proposals = (await api().get(`${SITE}/proposals`).expect(200)).body;
    expect(proposals).toEqual([{ id: board.proposals[0].id, name: 'הצעה בדויה', editUrl: '/workshops/vote' }]);
    await api().post(`${SITE}/proposals/${proposals[0].id}/vote`).send({ phone: PHONE }).expect(200);
    await api().post(`${SITE}/ideas`).send({ phone: PHONE, text: 'רעיון בדוי', type: 'WORKSHOP', wantsToLead: true }).expect(201);
    expect((await prisma.memberIdea.findFirstOrThrow()).text).toBe('סוג: סדנה · רוצה להוביל: כן\nרעיון בדוי');
    await api().get(`${SITE}/soon`).expect(200);
  });
});

describe('קישור ישיר לעריכה ב-CRM (editUrl)', () => {
  const saved = process.env.PUBLIC_BASE_URL;
  afterEach(() => { if (saved === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = saved; });

  it('כל פעילות, סדרה, מחזור והצבעה כוללים קישור למסך העריכה', async () => {
    process.env.PUBLIC_BASE_URL = 'https://crm.example.test/';
    const id = await activity();
    const list = (await api().get(`${SITE}/activities`).expect(200)).body.items;
    expect(list.find((a: { id: number }) => a.id === id).editUrl).toBe(`https://crm.example.test/workshops/${id}`);
    expect((await api().get(`${SITE}/activities/${id}`).expect(200)).body.editUrl).toBe(`https://crm.example.test/workshops/${id}`);

    const cycle = await prisma.scholarshipCycle.create({ data: { name: 'מחזור בדוי', year: 2027, registrationOpen: true } });
    const cycles = (await api().get(`${SITE}/scholarships/cycles`).expect(200)).body.items;
    expect(cycles.find((c: { id: number }) => c.id === cycle.id).editUrl).toBe(`https://crm.example.test/scholarships/${cycle.id}`);

    const s = (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2027, season: 'WINTER', startDate: addDays(todayDateOnly(), 30) }).expect(201)).body;
    await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN', weekday: 3, sessionsCount: 4, vendorId: 1, startTime: '18:00', endTime: '20:00', description: 'תיאור לאתר' }).expect(200);
    const series = (await api().get(`${SITE}/study/series`).expect(200)).body.items;
    expect(series.find((x: { id: number }) => x.id === s.id).editUrl).toBe(`https://crm.example.test/study?tab=series&series=${s.id}`);

    await api().post('/api/study/votes/items').send({ kind: 'TOPIC', name: 'נושא בדוי' }).expect(201);
    const item = await prisma.studyVoteItem.findFirstOrThrow({ where: { name: 'נושא בדוי' } });
    await api().put(`/api/study/votes/items/${item.id}`).send({ openNow: true }).expect(200);
    const votes = (await api().get(`${SITE}/study/votes`).expect(200)).body;
    expect(votes.topics[0].editUrl).toBe('https://crm.example.test/study?tab=votes');
  });

  it('בלי כתובת בסיס מוגדרת מוחזר נתיב יחסי', async () => {
    delete process.env.PUBLIC_BASE_URL;
    const id = await activity();
    expect((await api().get(`${SITE}/activities/${id}`).expect(200)).body.editUrl).toBe(`/workshops/${id}`);
  });
});
