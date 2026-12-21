import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

const mkMember = async () => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'יעל', lastName: `משפחה${seq}`, phone: `055-60000${String(seq).padStart(2, '0')}` });
  expect(r.status).toBe(201);
  return r.body as { id: number; phone: string };
};
const mkWorkshop = async (familyType: string | null = null, over: Record<string, unknown> = {}) => {
  const w = await prisma.workshop.create({ data: { kind: 'EVENT', name: `ערב ${++seq}`, format: 'SINGLE', status: 'PUBLISHED', familyType, ...over } });
  const s = await prisma.workshopSession.create({ data: { workshopId: w.id, date: parseDateOnly(addDays(todayDateOnly(), 10)) } });
  return { id: w.id, sessionId: s.id };
};
const family = async (id: number) => (await api().get(`/api/workshops/${id}/family`)).body;
const outbox = () => prisma.outboxMessage.count();

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
});

describe('ערב הורים', () => {
  it('הרשמה מהאתר ממתינה לאישור: בלי הודעה ובלי נוכחות עד שהצוות מאשר', async () => {
    const w = await mkWorkshop('PARENTS_EVENING');
    const m = await mkMember();
    expect((await api().get(`/api/public/workshops/${w.id}`)).body.familyChoices.BOTH).toContain('אבא ואמא');
    const missing = await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [] });
    expect(missing.body.error.code).toBe('FAMILY_CHOICE_REQUIRED');
    const before = await outbox();
    const ok = await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [], familyChoice: 'BOTH' });
    expect(ok.status).toBe(201);
    expect(ok.body.message).toContain('צריך אישור שלנו');
    expect(await outbox()).toBe(before);

    let f = await family(w.id);
    const reg = f.registrations[0];
    expect(reg).toMatchObject({ approval: 'PENDING', familyChoice: 'BOTH' });
    expect(reg.guests.map((g: { relation: string }) => g.relation)).toEqual(['FATHER', 'MOTHER']);
    expect((await api().get(`/api/sessions/${w.sessionId}/attendance`)).body.rows).toHaveLength(0);
    expect((await api().put(`/api/sessions/${w.sessionId}/attendance`).send({ registrationId: reg.id, status: 'PRESENT' })).body.error.code).toBe('NOT_APPROVED');
    expect((await api().put(`/api/sessions/${w.sessionId}/guest-attendance`).send({ guestId: reg.guests[0].id, status: 'PRESENT' })).status).toBe(409);

    expect((await api().post(`/api/registrations/${reg.id}/approve`)).status).toBe(200);
    expect(await outbox()).toBeGreaterThan(before);
    expect((await api().get(`/api/sessions/${w.sessionId}/attendance`)).body.rows).toHaveLength(1);

    // נוכחות פרטנית של כל אורח, בנפרד מהחבר
    await api().put(`/api/sessions/${w.sessionId}/guest-attendance`).send({ guestId: reg.guests[0].id, status: 'PRESENT' });
    await api().put(`/api/sessions/${w.sessionId}/guest-attendance`).send({ guestId: reg.guests[1].id, status: 'ABSENT' });
    f = await family(w.id);
    expect(f.registrations[0].guests.map((g: { attendance: Record<string, string> }) => g.attendance[w.sessionId])).toEqual(['PRESENT', 'ABSENT']);
    // לשונית הנוכחות מציגה כל אורח בנפרד, עם הקשר והסימון שלו
    const sheet = (await api().get(`/api/sessions/${w.sessionId}/attendance`)).body.rows[0];
    expect(sheet.guests.map((g: { label: string; status: string }) => [g.label, g.status])).toEqual([['אבא', 'PRESENT'], ['אמא', 'ABSENT']]);
    expect((await api().post(`/api/registrations/${reg.id}/approve`)).body.error.code).toBe('NOT_PENDING');
  });

  it('דחייה מבטלת את ההרשמה בלי הודעה אוטומטית, ואפשר להירשם שוב', async () => {
    const w = await mkWorkshop('PARENTS_EVENING');
    const m = await mkMember();
    await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [], familyChoice: 'CONSULT' });
    const reg = (await family(w.id)).registrations[0];
    expect(reg.guests).toHaveLength(0);
    const before = await outbox();
    expect((await api().post(`/api/registrations/${reg.id}/reject`)).body.registrations).toHaveLength(0);
    expect(await outbox()).toBe(before);
    expect((await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [], familyChoice: 'MOTHER' })).status).toBe(201);
  });

  it('הרשמה על ידי הצוות מאושרת מיד, ולכל משתתף עד שני אורחים', async () => {
    const w = await mkWorkshop('PARENTS_EVENING');
    const m = await mkMember();
    // "עם מי מגיעים" שאלת חובה גם בהוספה ידנית
    expect((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [] })).body.error.code).toBe('FAMILY_CHOICE_REQUIRED');
    const r = await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [], familyChoice: 'CONSULT' });
    expect(r.status).toBe(201);
    expect((await family(w.id)).registrations[0].approval).toBeNull();
    const listed = await api().get(`/api/workshops/${w.id}/registrations`);
    expect(listed.body[0].familyChoice).toBe('CONSULT');
    const three = await api().put(`/api/registrations/${r.body.id}/guests`).send({ guests: [{ relation: 'FATHER' }, { relation: 'MOTHER' }, { relation: 'FATHER' }] });
    expect(three.status).toBe(400);
    expect((await api().put(`/api/registrations/${r.body.id}/guests`).send({ guests: [{ relation: 'OTHER' }] })).status).toBe(400);
    const set = await api().put(`/api/registrations/${r.body.id}/guests`).send({ guests: [{ relation: 'OTHER', relationOther: 'סבתא' }] });
    const guest = set.body.registrations[0].guests[0];
    await api().put(`/api/sessions/${w.sessionId}/guest-attendance`).send({ guestId: guest.id, status: 'PRESENT' });
    // עדכון שמשאיר את אותו אורח לא מוחק את הנוכחות שלו
    const kept = await api().put(`/api/registrations/${r.body.id}/guests`).send({ guests: [{ id: guest.id, relation: 'OTHER', relationOther: 'סבתא' }, { relation: 'FATHER' }] });
    expect(kept.body.registrations[0].guests[0].attendance[w.sessionId]).toBe('PRESENT');
    // אורחים רק בערב הורים
    const other = await mkWorkshop();
    const r2 = await api().post(`/api/workshops/${other.id}/registrations`).send({ memberId: m.id, answers: [] });
    expect((await api().put(`/api/registrations/${r2.body.id}/guests`).send({ guests: [] })).body.error.code).toBe('WRONG_FAMILY_TYPE');
  });
});

describe('מפגש סיכום ופעילות הורים', () => {
  it('מפגש סיכום מקושר לערב הורים ואין בו הרשמה מהאתר', async () => {
    const evening = await mkWorkshop('PARENTS_EVENING');
    const w = await mkWorkshop();
    expect((await api().put(`/api/workshops/${w.id}/family`).send({ familyType: 'SUMMARY' })).status).toBe(400);
    const ok = await api().put(`/api/workshops/${w.id}/family`).send({ familyType: 'SUMMARY', linkedWorkshopId: evening.id });
    expect(ok.body).toMatchObject({ familyType: 'SUMMARY', linkedWorkshopId: evening.id });
    const m = await mkMember();
    expect((await api().post(`/api/public/workshops/${w.id}/register`).send({ phone: m.phone, answers: [] })).body.error.code).toBe('REGISTRATION_CLOSED');
    expect((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [] })).status).toBe(201); // סימון ידני של הצוות
    // ערב שיש לו מפגש סיכום לא משנה סוג
    expect((await api().put(`/api/workshops/${evening.id}/family`).send({ familyType: null })).body.error.code).toBe('FAMILY_TYPE_IN_USE');
  });

  it('בפעילות הורים אין הרשמה, והמשתתפים מסומנים כהורה של חבר', async () => {
    const w = await mkWorkshop('PARENTS_ACTIVITY');
    const m = await mkMember();
    expect((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [] })).status).toBe(409);
    expect((await api().post(`/api/workshops/${w.id}/parents`).send({ memberId: m.id })).status).toBe(400);
    const added = await api().post(`/api/workshops/${w.id}/parents`).send({ memberId: m.id, relation: 'MOTHER' });
    expect(added.body.parents).toHaveLength(1);
    expect((await api().post(`/api/workshops/${w.id}/parents`).send({ memberId: m.id, relation: 'MOTHER' })).status).toBe(409);
    expect((await api().get(`/api/members/${m.id}/family`)).body.events[0]).toMatchObject({ familyType: 'PARENTS_ACTIVITY', note: 'השתתף/ה: אמא' });
    expect((await api().delete(`/api/workshops/${w.id}/parents/${added.body.parents[0].id}`)).body.parents).toHaveLength(0);
  });
});

describe('אזור קשר משפחתי', () => {
  it('מתאימים לערב הורים, מי שלא השתתף עד כה, וסימון למי לפנות', async () => {
    const evening = await mkWorkshop('PARENTS_EVENING');
    const came = await mkMember();
    const never = await mkMember();
    const reg = await api().post(`/api/workshops/${evening.id}/registrations`).send({ memberId: came.id, answers: [], familyChoice: 'CONSULT' });
    await prisma.attendance.create({ data: { registrationId: reg.body.id, sessionId: evening.sessionId, status: 'PRESENT' } });
    await api().put(`/api/family/members/${never.id}`).send({ suitable: true });
    await api().put(`/api/family/events/${evening.id}/outreach`).send({ memberId: never.id, marked: true });
    const data = (await api().get(`/api/family?outreachFor=${evening.id}`)).body;
    const row = (id: number) => data.members.find((x: { id: number }) => x.id === id);
    expect(row(never.id)).toMatchObject({ suitable: true, attendedEvening: false, outreach: true });
    expect(row(came.id)).toMatchObject({ suitable: false, attendedEvening: true, outreach: false });
    expect(data.events).toHaveLength(1);
  });
});

describe('הפנינג בירוקרטיה', () => {
  const mkRequest = async (type = 'BUREAUCRATIC') => {
    const m = await mkMember();
    const r = await api().post('/api/service-requests').send({ memberId: m.id, type, subject: `פנייה ${++seq}` });
    expect(r.status).toBe(201);
    return r.body.id as number;
  };

  it('סימון תוצאה מעדכן סטטוס והיסטוריה; "בתהליך" נשאר פתוח; הצביעה באדום רק לפי סף שהוגדר', async () => {
    const [a, b] = [await mkRequest(), await mkRequest()];
    await mkRequest('RIGHTS');
    let board = (await api().get('/api/bureaucracy')).body;
    expect(board).toMatchObject({ openCount: 2, threshold: null, overThreshold: false });
    expect(board.openByType).toMatchObject({ BUREAUCRATIC: 2, RIGHTS: 1 });
    await api().put('/api/bureaucracy/threshold').send({ threshold: 2 });
    expect((await api().get('/api/bureaucracy')).body.overThreshold).toBe(true);

    expect((await api().post(`/api/bureaucracy/${a}/outcome`).send({ outcome: 'HANDLED_AT_HAPPENING' })).status).toBe(400);
    await api().post(`/api/bureaucracy/${a}/outcome`).send({ outcome: 'HANDLED_AT_HAPPENING', happeningDate: '2026-07-26' });
    board = (await api().post(`/api/bureaucracy/${b}/outcome`).send({ outcome: 'IN_PROGRESS' })).body;
    expect(board.openCount).toBe(1);
    expect(board.items.find((i: { id: number }) => i.id === a)).toMatchObject({ status: 'HANDLED', open: false, happeningDate: '2026-07-26' });
    expect((await prisma.serviceRequestEvent.findMany({ where: { requestId: a, type: 'STATUS_CHANGE' } }))[0].description).toContain('26.07.2026');
  });

  it('פנייה מסוג אחר לא מקבלת תוצאת הפנינג', async () => {
    const id = await mkRequest('RIGHTS');
    expect((await api().post(`/api/bureaucracy/${id}/outcome`).send({ outcome: 'IN_PROGRESS' })).body.error.code).toBe('NOT_BUREAUCRATIC');
  });
});

describe('הרשאות', () => {
  afterAll(() => { process.env.AUTH_DISABLED = '1'; });

  it('קשר משפחתי: מגשר ועו"סיות בלבד. הפנינג: אזור סוציאלי בלבד', async () => {
    await ensureDefaultUsers();
    const m = await mkMember();
    process.env.AUTH_DISABLED = '0';
    const users = await prisma.appUser.findMany();
    const by = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    for (const role of ['MEDIATOR', 'SOCIAL_WORKER', 'LEAD_SOCIAL_WORKER']) expect((await api().get('/api/family').set(by(role))).status).toBe(200);
    for (const role of ['GENERAL_MANAGER', 'WORKSHOP_MANAGER', 'NURSE', 'PROGRAM_COORDINATOR', 'FINANCE_MANAGER']) {
      expect((await api().get('/api/family').set(by(role))).status).toBe(403);
      expect((await api().get(`/api/members/${m.id}/family`).set(by(role))).status).toBe(403);
    }
    expect((await api().get('/api/bureaucracy').set(by('MEDIATOR'))).status).toBe(403);
    expect((await api().get('/api/bureaucracy').set(by('SOCIAL_WORKER'))).status).toBe(200);
    expect((await api().put('/api/bureaucracy/threshold').set(by('SOCIAL_WORKER')).send({ threshold: 5 })).status).toBe(403);
  });
});

describe('מפגש סיכום: משתתפים צפויים מערב ההורים', () => {
  it('מוסיף רק את מי שנכח בערב, בלי כפילויות ובלי הודעות', async () => {
    const evening = await mkWorkshop('PARENTS_EVENING');
    const [came, absent] = [await mkMember(), await mkMember()];
    const regCame = await prisma.registration.create({ data: { memberId: came.id, workshopId: evening.id } });
    await prisma.registration.create({ data: { memberId: absent.id, workshopId: evening.id } });
    await prisma.attendance.create({ data: { registrationId: regCame.id, sessionId: evening.sessionId, status: 'PRESENT' } });

    const summary = await mkWorkshop('SUMMARY', { linkedWorkshopId: evening.id });
    const before = await outbox();
    expect((await api().post(`/api/workshops/${summary.id}/import-evening-attendees`)).body.added).toBe(1);
    expect((await api().post(`/api/workshops/${summary.id}/import-evening-attendees`)).body.added).toBe(0);
    const regs = await prisma.registration.findMany({ where: { workshopId: summary.id } });
    expect(regs.map((r) => r.memberId)).toEqual([came.id]);
    expect(await outbox()).toBe(before);

    expect((await api().post(`/api/workshops/${evening.id}/import-evening-attendees`)).status).toBe(409);
  });
});
