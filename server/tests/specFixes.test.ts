import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { intakeSweep } from '../src/intake/intakeService';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** תקלות שנמצאו בבדיקה מול האפיון (docs/spec-check-members-workshops-intake.md) */
const app = createApp();
const api = () => request(app);
const day = (n: number) => addDays(todayDateOnly(), n);
let seq = 0;

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
});

const mkMember = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'בדוי', lastName: `חבר${seq}`, phone: `05055500${String(seq).padStart(2, '0')}`, birthYear: 1999, ...over }).expect(201);
  return r.body as { id: number; phone: string };
};
const mkWorkshop = async (over: Record<string, unknown> = {}) =>
  (await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: 'סדנת בדיקה', format: 'SINGLE', startDate: day(10), startTime: '18:00', ...over }).expect(201)).body;

describe('T1: פרסום דורש הרשאת ניהול גם דרך שדה הסטטוס', () => {
  const as = async (role: string) => (await prisma.appUser.create({ data: { name: `${role}-${(seq += 1)}`, role } })).id;
  const put = (userId: number, id: number, body: object) => api().put(`/api/workshops/${id}`).set('x-demo-user', String(userId)).send(body);

  it('בלי ניהול אי אפשר להעביר פעילות לא חיה למצב חי', async () => {
    const mediator = await as('MEDIATOR');
    const coordinator = await as('PROGRAM_COORDINATOR');
    for (const userId of [mediator, coordinator]) {
      const w = await mkWorkshop();
      await prisma.workshop.update({ where: { id: w.id }, data: { coordinatorId: coordinator } });
      for (const status of ['PUBLISHED', 'ONGOING']) await put(userId, w.id, { status }).expect(403);
      for (const from of ['CANCELLED', 'FINISHED']) {
        await prisma.workshop.update({ where: { id: w.id }, data: { status: from } });
        await put(userId, w.id, { status: 'PUBLISHED' }).expect(403);
      }
    }
  });

  it('עריכה רגילה נשארת אפשרית, ומנהל אירועים מפרסם', async () => {
    const mediator = await as('MEDIATOR');
    const manager = await as('WORKSHOP_MANAGER');
    const w = await mkWorkshop();
    await put(mediator, w.id, { name: 'שם חדש', status: 'DRAFT' }).expect(200); // סטטוס ללא שינוי
    await put(manager, w.id, { status: 'PUBLISHED' }).expect(200);
    await put(mediator, w.id, { name: 'עוד שם', status: 'PUBLISHED', registrationOpen: false }).expect(200);
    await put(mediator, w.id, { status: 'ONGOING' }).expect(200); // כבר מפורסם
    await put(mediator, w.id, { status: 'CANCELLED' }).expect(200);
  });
});

describe('T2: טלפון משותף לא מקשר מועמד לכרטיס של אדם אחר', () => {
  const join = async (over: Record<string, unknown>) =>
    (await api().post('/api/public/join').send({ firstName: 'אדם', lastName: 'אחר', birthDate: '2000-05-05', phone: '0505550900', ...over }).expect(201)).body.id as number;
  const accept = async (id: number) => {
    await prisma.candidate.update({ where: { id }, data: { status: 'MAYBE_FUTURE' } });
    const { acceptCandidate } = await import('../src/intake/intakeService');
    await acceptCandidate(id, false);
    return (await prisma.candidate.findUniqueOrThrow({ where: { id } })).memberId!;
  };

  it('שם ות"ז אחרים: נוצר כרטיס חבר חדש, ומוצגת התראה על הטלפון המשותף', async () => {
    const member = await mkMember({ phone: '0505550900', nationalId: '111111118' });
    const id = await join({ nationalId: '222222226' });
    const card = (await api().get(`/api/intake/candidates/${id}`).expect(200)).body;
    expect(card.existingMemberId).toBeNull();
    expect(card.sharedPhoneMember).toMatchObject({ id: member.id });
    expect(await accept(id)).not.toBe(member.id);
    expect(await prisma.member.count()).toBe(2);
  });

  it('רשומה ישנה שכבר קושרה בטעות לא מתקבלת לכרטיס הלא נכון', async () => {
    const member = await mkMember({ phone: '0505550900' });
    const id = await join({});
    await prisma.candidate.update({ where: { id }, data: { existingMemberId: member.id } });
    expect(await accept(id)).not.toBe(member.id);
  });

  it('גם בקשה קודמת של בן משפחה שהתקבל לא מעבירה את הקישור', async () => {
    const first = await join({ firstName: 'ראשון', lastName: 'במשפחה' });
    const firstMember = await accept(first);
    const second = await join({ firstName: 'שני', lastName: 'במשפחה' });
    expect(await accept(second)).not.toBe(firstMember);
  });

  it('אותו אדם עדיין מזוהה: לפי ת"ז, או לפי טלפון ושם', async () => {
    const byId = await mkMember({ nationalId: '333333334', firstName: 'שם', lastName: 'ישן' });
    expect(await accept(await join({ nationalId: '333333334', phone: '0505550901' }))).toBe(byId.id);
    const byName = await mkMember({ phone: '0505550902', firstName: 'דנה', lastName: 'בדויה' });
    expect(await accept(await join({ firstName: ' דנה ', lastName: 'בדויה', phone: '050-555-0902' }))).toBe(byName.id);
    expect(await prisma.member.count()).toBe(2);
  });
});

describe('T4: מועמד שכתב הערה הגיב, ולא עובר ל"באוויר"', () => {
  const invited = async () => {
    await api().post('/api/intake/sessions').send({ date: day(40), startTime: '18:00' }).expect(201);
    const id = (await api().post('/api/public/join').send({ firstName: 'בדוי', lastName: 'מועמד', birthDate: '2000-05-05', phone: '0505550100' })).body.id as number;
    await api().post(`/api/intake/candidates/${id}/invite-group`).expect(200);
    const card = (await api().get(`/api/intake/candidates/${id}`)).body;
    return { id, token: card.invitations[0].link.split('/').pop() as string };
  };
  const later = () => new Date(Date.now() + 8 * 86_400_000);

  it('נשאר בהוזמן, מופיע בתזכורות לרכז, ואפשר לשלוח לו הזמנה חדשה', async () => {
    const { id, token } = await invited();
    await api().post(`/api/intake/candidates/${id}/invite-group`).expect(409); // בלי הערה אין הזמנה כפולה
    await api().post(`/api/public/invitations/${token}/respond`).send({ note: 'המועדים לא מתאימים לי' }).expect(200);
    await intakeSweep(later());
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id } })).status).toBe('INVITED_GROUP');
    const alerts = (await api().get('/api/intake/summary').expect(200)).body.alerts;
    expect(alerts.waitingForReply).toEqual([expect.objectContaining({ id })]);
    await api().post(`/api/intake/candidates/${id}/invite-group`).expect(200);
    expect((await api().get('/api/intake/summary')).body.alerts.waitingForReply).toEqual([]);
  });

  it('מי שלא הגיב בכלל עדיין עובר ל"באוויר"', async () => {
    const { id } = await invited();
    await intakeSweep(later());
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id } })).status).toBe('AIR');
  });
});

describe('T10: בבקשה חוזרת תמיד כתוב מה קרה בפעם הקודמת', () => {
  const body = { firstName: 'בדוי', lastName: 'חוזר', birthDate: '2000-05-05', phone: '0505550101' };
  const reasonOfRepeat = async () => {
    const id = (await api().post('/api/public/join').send(body).expect(201)).body.id;
    return (await api().get(`/api/intake/candidates/${id}`)).body.repeatReason;
  };

  it('קודמת שהוזמנה ולא השתבצה, קודמת שבתהליך, וקודמת שהתקבלה', async () => {
    await api().post('/api/intake/sessions').send({ date: day(40), startTime: '18:00' });
    const first = (await api().post('/api/public/join').send(body)).body.id;
    await api().post(`/api/intake/candidates/${first}/invite-group`);
    expect(await reasonOfRepeat()).toBe('INVITED_NOT_SIGNED');

    const latest = () => prisma.candidate.findFirstOrThrow({ orderBy: { id: 'desc' } });
    await prisma.candidate.update({ where: { id: (await latest()).id }, data: { status: 'AWAITING_PERSONAL', outcomeCode: null } });
    expect(await reasonOfRepeat()).toBe('PERSONAL_NOT_SCHEDULED');

    await prisma.candidate.update({ where: { id: (await latest()).id }, data: { status: 'ACCEPTED', outcomeCode: null } });
    expect(await reasonOfRepeat()).toBe('PREVIOUS_ACCEPTED');
  });
});

describe('T6: מספר המפגשים נשמר גם בלי תאריך', () => {
  it('כשמוסיפים תאריך נוצרים כל המפגשים, פעם אחת, ומתוזמנות תזכורות', async () => {
    const w = await mkWorkshop({ format: 'MULTI', sessionCount: 5, startDate: '' });
    expect(w).toMatchObject({ sessionCount: 0, plannedSessionCount: 5 });
    const m = await mkMember();
    const reg = (await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id }).expect(201)).body;
    await api().put(`/api/workshops/${w.id}`).send({ name: 'בלי תאריך' }).expect(200);
    const after = (await api().put(`/api/workshops/${w.id}`).send({ startDate: day(10) }).expect(200)).body;
    expect(after).toMatchObject({ sessionCount: 5, startDate: day(10), endDate: day(38) });
    expect(await prisma.scheduledJob.count({ where: { status: 'PENDING', dedupeKey: { startsWith: `reminder:registration:${reg.id}:` } } })).toBe(5);
    expect((await api().put(`/api/workshops/${w.id}`).send({ startDate: day(20) }).expect(200)).body.sessionCount).toBe(5);
  });

  it('בסדנה חד פעמית אין מספר מתוכנן', async () => {
    expect((await mkWorkshop({ startDate: '' })).plannedSessionCount).toBeNull();
  });
});

describe('T7: בחריגות רק ביטול שהחבר עשה בעצמו', () => {
  it('ביטול של הצוות לא נספר; ביטול מקישור התזכורת ומ"האירועים שלי" נספרים', async () => {
    const m = await mkMember();
    const regs: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const w = await mkWorkshop();
      await api().post(`/api/workshops/${w.id}/publish`).expect(200);
      regs.push((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id }).expect(201)).body.id);
    }
    await api().post(`/api/registrations/${regs[0]}/cancel`).send({ reason: 'טעות של הצוות' }).expect(200);
    const token = (await prisma.registration.findUniqueOrThrow({ where: { id: regs[1] } })).token!;
    await api().post(`/api/public/rsvp/${token}/cancel`).expect(200);
    await api().post('/api/me/cancel').send({ phone: m.phone, registrationId: regs[2], code: '123456' }).expect(200);
    const rows = (await api().get(`/api/members/${m.id}/exceptions`).expect(200)).body as { id: string; type: string }[];
    expect(rows.filter((r) => r.type === 'CANCELLATION').map((r) => r.id).sort()).toEqual([`c${regs[1]}`, `c${regs[2]}`].sort());
  });
});

describe('T9: סימון כל מי שלא סומן כ"לא הגיע"', () => {
  it('מסמן רק את מי שטרם סומן, ולא נוגע בממתינים לאישור ובמבוטלים', async () => {
    const w = await mkWorkshop({ startDate: day(0) });
    const regs: number[] = [];
    for (let i = 0; i < 4; i += 1) regs.push((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: (await mkMember()).id }).expect(201)).body.id);
    await api().post(`/api/registrations/${regs[2]}/cancel`).send({}).expect(200);
    await prisma.registration.update({ where: { id: regs[3] }, data: { approval: 'PENDING' } });
    const session = (await api().get(`/api/workshops/${w.id}/sessions`)).body[0];
    await api().put(`/api/sessions/${session.id}/attendance`).send({ registrationId: regs[0], status: 'PRESENT' }).expect(200);
    const res = (await api().post(`/api/sessions/${session.id}/attendance/mark-absent`).expect(200)).body;
    expect(res.summary).toMatchObject({ registered: 2, present: 1, absent: 1, unmarked: 0 });
    expect(await prisma.attendance.count()).toBe(2);
  });

  it('אי אפשר לסמן מפגש עתידי, ובלי הרשאת עריכה בסדנאות', async () => {
    const w = await mkWorkshop({ startDate: day(3) });
    const session = (await api().get(`/api/workshops/${w.id}/sessions`)).body[0];
    expect((await api().post(`/api/sessions/${session.id}/attendance/mark-absent`).expect(409)).body.error.code).toBe('SESSION_NOT_STARTED');
    const viewer = await prisma.appUser.create({ data: { name: 'צופה', role: 'SOCIAL_WORKER' } });
    await api().post(`/api/sessions/${session.id}/attendance/mark-absent`).set('x-demo-user', String(viewer.id)).expect(403);
  });
});
