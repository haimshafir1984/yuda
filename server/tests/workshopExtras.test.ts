import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { runDueJobs } from '../src/messaging/scheduler';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

const mkMember = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'רות', lastName: `תוספות${seq}`, phone: `058-90000${String(seq).padStart(2, '0')}`, ...over });
  expect(r.status).toBe(201);
  return r.body as { id: number; phone: string };
};
const mkPublished = async (settings: Record<string, unknown> = {}, days = 10) => {
  const w = await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: `סדנה ${++seq}`, format: 'SINGLE', startDate: addDays(todayDateOnly(), days), startTime: '18:00', endTime: '20:00' });
  await api().post(`/api/workshops/${w.body.id}/publish`);
  if (Object.keys(settings).length) expect((await api().put(`/api/workshops/${w.body.id}`).send(settings)).status).toBe(200);
  return w.body.id as number;
};
const register = async (workshopId: number, memberId: number) => {
  const r = await api().post(`/api/workshops/${workshopId}/registrations`).send({ memberId, answers: [] });
  expect(r.status).toBe(201);
  return r.body.id as number;
};
const tokenOf = async (id: number) => (await prisma.registration.findUniqueOrThrow({ where: { id } })).token!;
const jobTimes = async () =>
  (await prisma.scheduledJob.findMany({ where: { type: 'workshop.reminder', status: 'PENDING' }, orderBy: { runAt: 'asc' } })).map((j) => `${j.runAt.getHours()}:${String(j.runAt.getMinutes()).padStart(2, '0')}`);

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
});

describe('תזכורות לפי פעילות', () => {
  it('שעה ונוסח לפי הפעילות, תזמון מחדש אחרי שינוי, וכל תזכורת כוללת קישור אישי', async () => {
    const w = await mkPublished();
    const m = await mkMember();
    const reg = await register(w, m.id);
    expect(await jobTimes()).toEqual(['8:00']);
    const token = await tokenOf(reg);
    expect((await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'registration.confirmed' } })).body).toContain(`/rsvp/${token}`);

    const saved = await api().put(`/api/workshops/${w}/reminders`).send({ morningReminderTime: '07:30', morningReminderText: 'בוקר אור {{שם}}, היום {{פעילות}}', dayBeforeReminder: true, dayBeforeTime: '17:15', dayBeforeText: '' });
    expect(saved.status).toBe(200);
    expect((await jobTimes()).sort()).toEqual(['17:15', '7:30']);

    await runDueJobs(new Date(Date.now() + 40 * 86_400_000));
    const sent = await prisma.outboxMessage.findMany({ where: { templateKey: { startsWith: 'workshop.reminder' } } });
    expect(sent).toHaveLength(2);
    expect(sent.every((s) => s.body.includes(`/rsvp/${token}`))).toBe(true);
    expect(sent.find((s) => s.templateKey === 'workshop.reminder.morning')!.body).toContain('בוקר אור רות');
    expect((await api().get(`/api/workshops/${w}/reminders`)).body.rows[0]).toMatchObject({ sent: 2, failed: 0 });
  });

  it('שעת ברירת המחדל נלקחת מההגדרות הכלליות', async () => {
    await api().put('/api/workshop-settings').send({ reminderTime: '09:45' });
    await register(await mkPublished(), (await mkMember()).id);
    expect(await jobTimes()).toEqual(['9:45']);
  });
});

describe('אישור וביטול מקישור התזכורת', () => {
  it('"אני אגיע" נרשם בדוח; ביטול מסיר מהרשימה, מציג את ההודעה, ולא ניתן פעמיים', async () => {
    const w = await mkPublished({ isPaid: true, price: 50 });
    const reg = await register(w, (await mkMember()).id);
    const url = `/api/public/rsvp/${await tokenOf(reg)}`;
    expect((await api().get(url)).body).toMatchObject({ state: 'ACTIVE', confirmed: false, isPaid: true });
    expect((await api().post(`${url}/confirm`)).body.confirmed).toBe(true);
    let report = (await api().get(`/api/workshops/${w}/reminders`)).body;
    expect(report.rows[0].confirmedSessionIds).toHaveLength(1);

    const cancel = await api().post(`${url}/cancel`);
    expect(cancel.body.message).toBe('אוקיי קיבלנו את הביטול, תודה שפינית מקום למישהו אחר');
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg } })).status).toBe('CANCELLED');
    report = (await api().get(`/api/workshops/${w}/reminders`)).body;
    expect(report.rows[0].cancelledByReminder).toBe(true);
    expect((await api().post(`${url}/cancel`)).body.error.code).toBe('NOT_ACTIVE');
    expect((await api().get('/api/public/rsvp/not-a-token')).status).toBe(404);
  });
});

describe('רשימת המתנה', () => {
  it('מופעלת רק כשהרישום סגור; הצטרפות פעם אחת; הצוות רושם ממתין; פתיחת הרישום מכבה', async () => {
    const w = await mkPublished();
    expect((await api().put(`/api/workshops/${w}/waitlist`).send({ enabled: true })).body.error.code).toBe('WAITLIST_NOT_ALLOWED');
    await api().put(`/api/workshops/${w}`).send({ registrationOpen: false });
    expect((await api().put(`/api/workshops/${w}/waitlist`).send({ enabled: true })).status).toBe(200);
    expect((await api().get(`/api/public/workshops/${w}`)).body.waitlistAvailable).toBe(true);

    const m = await mkMember();
    const join = () => api().post(`/api/public/workshops/${w}/waitlist`).send({ phone: m.phone, answers: [] });
    expect((await join()).body.message).toContain('הוספנו אותך לרשימת ההמתנה');
    expect((await join()).body.error.code).toBe('ALREADY_WAITING');

    const restricted = await mkMember();
    await prisma.memberRestriction.create({ data: { memberId: restricted.id, reason: 'בדיקה' } });
    expect((await api().post(`/api/public/workshops/${w}/waitlist`).send({ phone: restricted.phone, answers: [] })).body.error.code).toBe('RESTRICTED');

    const list = (await api().get(`/api/workshops/${w}/waitlist`)).body;
    expect(list.entries).toHaveLength(1);
    const done = await api().post(`/api/workshops/${w}/waitlist/${list.entries[0].id}/register`);
    expect(done.status).toBe(200);
    expect(done.body.entries).toHaveLength(0);
    expect(await prisma.registration.count({ where: { workshopId: w, memberId: m.id, status: 'ACTIVE' } })).toBe(1);
    expect((await join()).body.error.code).toBe('ALREADY_REGISTERED');

    await api().put(`/api/workshops/${w}`).send({ registrationOpen: true });
    expect((await api().get(`/api/workshops/${w}/waitlist`)).body.enabled).toBe(false);
  });
});

describe('תהליך קבלה ונוסחי ברירת מחדל', () => {
  it('הרשמה מהאתר ממתינה לאישור ומציגה את הודעת הקבלה', async () => {
    const w = await mkPublished({ hasAcceptance: true });
    await api().put('/api/workshop-settings').send({ acceptanceMessage: 'נחזור אליך אחרי בדיקה' });
    const m = await mkMember();
    const r = await api().post(`/api/public/workshops/${w}/register`).send({ phone: m.phone, answers: [] });
    expect(r.body.message).toBe('נחזור אליך אחרי בדיקה');
    const reg = await prisma.registration.findFirstOrThrow({ where: { workshopId: w } });
    expect(reg.approval).toBe('PENDING');
    expect(await prisma.outboxMessage.count()).toBe(0);
    await api().post(`/api/registrations/${reg.id}/approve`);
    expect(await prisma.outboxMessage.count()).toBe(1);
    // הרשמה על ידי הצוות לא דורשת אישור
    const admin = await register(w, (await mkMember()).id);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: admin } })).approval).toBeNull();
  });

  it('נוסח ברירת מחדל מההגדרות מוצג כשלפעילות אין נוסח משלה', async () => {
    await api().put('/api/workshop-settings').send({ closedMessage: 'ההרשמה הסתיימה, נתראה בפעם הבאה' });
    const w = await mkPublished({ registrationOpen: false });
    expect((await api().get(`/api/public/workshops/${w}`)).body.closedReason).toBe('ההרשמה הסתיימה, נתראה בפעם הבאה');
  });
});

describe('"בקרוב"', () => {
  it('שליחה אחת למתעניינים, ואחריה הכרטיס יורד מפרסום ונסגר להצטרפות', async () => {
    const card = (await api().post('/api/soon').send({ name: 'סדנת צילום', line2: 'בהנחיית דנה', line3: '' })).body;
    const m = await mkMember();
    expect((await api().post(`/api/public/soon/${card.id}/interest`).send({ phone: m.phone })).status).toBe(409); // לא מפורסם
    await api().post(`/api/soon/${card.id}/publish`).send({ published: true });
    expect((await api().get('/api/public/soon')).body).toHaveLength(1);
    await api().post(`/api/public/soon/${card.id}/interest`).send({ phone: m.phone });
    await api().post(`/api/public/soon/${card.id}/interest`).send({ phone: m.phone }); // בלי כפילות
    const sent = await api().post(`/api/soon/${card.id}/send`).send({ channel: 'SMS', text: 'שלום {{שם}}, נפתחה ההרשמה ל{{פעילות}}' });
    expect(sent.body).toMatchObject({ published: false, result: { sent: 1, notSent: 0 } });
    expect((await prisma.outboxMessage.findFirstOrThrow()).body).toBe('שלום רות, נפתחה ההרשמה לסדנת צילום');
    expect((await api().post(`/api/soon/${card.id}/send`).send({ channel: 'SMS', text: 'שוב' })).status).toBe(409);
    expect((await api().post(`/api/soon/${card.id}/publish`).send({ published: true })).status).toBe(409);
    expect((await api().post(`/api/public/soon/${card.id}/interest`).send({ phone: (await mkMember()).phone })).status).toBe(409);
  });
});

describe('הצביעו והשפיעו', () => {
  it('עד 4 הצבעות בחודש, בלי כפילות; אחרי חודש אפשר שוב; רעיונות נשמרים עם שם החבר', async () => {
    for (let i = 1; i <= 5; i += 1) await api().post('/api/proposals').send({ name: `הצעה ${i}`, published: true });
    await api().post('/api/proposals').send({ name: 'לא מפורסמת', published: false });
    const open = (await api().get('/api/public/vote')).body as { id: number }[];
    expect(open).toHaveLength(5);
    const m = await mkMember();
    const vote = (id: number) => api().post('/api/public/vote').send({ phone: m.phone, proposalId: id });
    for (const p of open.slice(0, 4)) expect((await vote(p.id)).status).toBe(200);
    expect((await vote(open[0].id)).body.error.code).toBe('ALREADY_VOTED');
    expect((await vote(open[4].id)).body.error.code).toBe('VOTE_LIMIT');
    await prisma.proposalVote.updateMany({ data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    expect((await vote(open[4].id)).status).toBe(200);

    await api().post('/api/public/vote/idea').send({ phone: m.phone, text: 'חוג בישול' });
    const board = (await api().get('/api/proposals')).body;
    expect(board.ideas[0]).toMatchObject({ text: 'חוג בישול', memberId: m.id });
    expect(board.proposals.find((p: { id: number }) => p.id === open[4].id)).toMatchObject({ votes: 1 });
  });
});
