import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** הדף האישי של החבר: במצב בדיקות פתוח רק לטלפונים שהוגדרו בסביבה (MEMBER_PHONES) */
const app = createApp();
const api = () => request(app);
const saved = { ...process.env };
const KEYS = ['AUTH_MODE', 'MEMBER_PHONES'];
const restore = () => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
};
const testMode = (phones: string) => Object.assign(process.env, { AUTH_MODE: 'test', MEMBER_PHONES: phones });

const LISTED = '054-7400001';
const OTHER = '054-7400002';

const member = async (phone: string) =>
  (await api().post('/api/members').send({ firstName: 'טסט', lastName: 'דף', phone, gender: 'FEMALE', birthYear: 1960 }).expect(201)).body.id as number;
const registered = async (memberId: number, name: string) => {
  const w = await api().post('/api/workshops').send({ kind: 'EVENT', name, format: 'SINGLE', startDate: addDays(todayDateOnly(), 10), startTime: '10:00', endTime: '12:00' }).expect(201);
  await api().post(`/api/workshops/${w.body.id}/publish`).expect(200);
  await api().post(`/api/workshops/${w.body.id}/registrations`).send({ memberId }).expect(201);
  return w.body.id as number;
};
const inCycle = async (memberId: number, name: string, status = 'RUNNING') => {
  const cycle = await prisma.scholarshipCycle.create({ data: { name, year: 2027, status } });
  return (await prisma.scholarshipParticipant.create({ data: { cycleId: cycle.id, memberId } })).id;
};
const lookup = (phone: string) => api().post('/api/me/lookup').send({ phone });
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

beforeEach(async () => {
  restore();
  await resetDb();
  await ensureDefaultTemplates();
});
afterAll(restore);

describe('הדף האישי במצב בדיקות', () => {
  it('בלי רשימת טלפונים הדף סגור', async () => {
    await member(LISTED);
    testMode('');
    await lookup(LISTED).expect(503);
  });

  it('טלפון מהרשימה נכנס, בכל צורת כתיבה, ורואה את השם והטלפון', async () => {
    await member(LISTED);
    testMode(' 0547400001 , 050-0000000');
    const r = await lookup('54-740-0001').expect(200);
    expect(r.body).toMatchObject({ name: 'טסט דף', phone: LISTED });
  });

  it('טלפון שלא ברשימה נדחה בצפייה, בביטול ובעדכון, גם אם הוא של חבר', async () => {
    const id = await member(OTHER);
    await registered(id, 'אירוע של אחר');
    const regId = (await lookup(OTHER).expect(200)).body.events[0].registrationId;
    testMode(LISTED);
    const r = await lookup(OTHER).expect(403);
    expect(r.body.error.code).toBe('NOT_LISTED');
    await api().post('/api/me/cancel').send({ phone: OTHER, registrationId: regId, code: '123456' }).expect(403);
    await api().post('/api/me/update').send({ phone: OTHER, code: '123456', email: 'x@example.org' }).expect(403);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: regId } })).status).toBe('ACTIVE');
  });
});

describe('מה מוצג בדף האישי', () => {
  it('תכניות מלגות פעילות מופיעות, ומחזור שהסתיים לא', async () => {
    const id = await member(LISTED);
    await inCycle(id, 'מחזור רץ');
    await inCycle(id, 'מחזור ישן', 'FINISHED');
    expect(names((await lookup(LISTED).expect(200)).body.programs)).toEqual(['מחזור רץ']);
  });

  it('אפשר לבטל השתתפות בתכנית, רק עם הקוד ורק בתכנית של החבר', async () => {
    const id = await member(LISTED);
    const mine = await inCycle(id, 'שלי');
    const theirs = await inCycle(await member(OTHER), 'של אחר');
    const leave = (participantId: number, code = '123456') => api().post('/api/me/leave-program').send({ phone: LISTED, participantId, code });
    await leave(mine, '000000').expect(403);
    await leave(theirs).expect(404);
    expect((await leave(mine).expect(200)).body.programs).toEqual([]);
    expect(await prisma.scholarshipParticipant.findUniqueOrThrow({ where: { id: mine } })).toMatchObject({ status: 'LEFT', leftAt: todayDateOnly() });
  });

  it('פעילות שהוסרה לא מופיעה', async () => {
    const id = await member(LISTED);
    const w = await registered(id, 'אירוע שהוסר');
    await registered(id, 'אירוע קיים');
    await api().post(`/api/workshops/${w}/hide`).expect(200);
    expect(names((await lookup(LISTED).expect(200)).body.events)).toEqual(['אירוע קיים']);
  });
});
