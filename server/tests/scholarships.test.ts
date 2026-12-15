import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** תכנית מלגות לסטודנטים: מחזורים, מרצים, מפגשים, מועמדים, משתתפים, נוכחות, משימות וזכאות */
const app = createApp();
const api = () => request(app);
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); await ensureDefaultTemplates(); n = 0; });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const member = (data: object = {}) => {
  n += 1;
  return prisma.member.create({ data: { firstName: `סטודנט${n}`, lastName: 'בדוי', phone: `050-000${String(n).padStart(4, '0')}`, phoneNormalized: `050000${String(n).padStart(4, '0')}`, joinDate: parseDateOnly('2024-01-01'), ...data } });
};
const lecturer = () => prisma.vendor.create({ data: { name: 'מרצה בדוי', kind: 'REGULAR' } });
const cycle = async (body: object = {}) => (await api().post('/api/scholarships/cycles').send({ name: 'נופל וקם', year: 2027, ...body }).expect(201)).body;
const detail = async (id: number) => (await api().get(`/api/scholarships/cycles/${id}`).expect(200)).body;
const candidate = (cycleId: number, memberId: number) => api().post(`/api/scholarships/cycles/${cycleId}/candidates`).send({ memberId });
async function participant(cycleId: number, memberId: number, participation = 'FULL') {
  const c = (await candidate(cycleId, memberId).expect(201)).body;
  await api().post(`/api/scholarships/candidates/${c.id}/accept`).send({ participation }).expect(200);
  return prisma.scholarshipParticipant.findFirstOrThrow({ where: { cycleId, memberId } });
}
const addSessions = async (cycleId: number, sessions: object[]) => (await api().post(`/api/scholarships/cycles/${cycleId}/sessions`).send({ sessions }).expect(200)).body.sessions as { id: number; date: string; price: number | null }[];
const attend = (sessionId: number, presentParticipantIds: number[], held = true) => api().put(`/api/scholarships/sessions/${sessionId}/attendance`).send({ held, presentParticipantIds });

describe('מחזורים', () => {
  it('חובה רק שם ושנה, והמחזור מתחיל כ"טרם התחיל" עם רישום סגור', async () => {
    await api().post('/api/scholarships/cycles').send({ name: 'בלי שנה' }).expect(400);
    const c = await cycle();
    expect(c).toMatchObject({ name: 'נופל וקם', year: 2027, status: 'UPCOMING', registrationOpen: false });
  });

  it('עובר ל"מתקיים כעת" לבד בתאריך המפגש הראשון, ו"הסתיים" ממלא תאריך סיום', async () => {
    const c = await cycle();
    await addSessions(c.id, [{ date: addDays(todayDateOnly(), -1) }]);
    expect((await detail(c.id)).status).toBe('RUNNING');
    const done = (await api().put(`/api/scholarships/cycles/${c.id}`).send({ status: 'FINISHED' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'FINISHED', endDate: todayDateOnly() });
  });

  it('מציע מפגש שבועי לאורך שנה מתאריך ההתחלה', async () => {
    const c = await cycle({ startDate: '2026-10-13' });
    const dates = (await api().get(`/api/scholarships/cycles/${c.id}/session-suggestions`).expect(200)).body;
    expect(dates).toHaveLength(53);
    expect(dates.slice(0, 2)).toEqual(['2026-10-13', '2026-10-20']);
    await api().get(`/api/scholarships/cycles/${(await cycle()).id}/session-suggestions`).expect(400);
  });

  it('קביעת יום ותאריך התחלה יוצרת לבד מפגשים שבועיים, פעם אחת בלבד', async () => {
    const c = await cycle();
    await api().put(`/api/scholarships/cycles/${c.id}`).send({ weekday: 2 }).expect(200);
    expect((await detail(c.id)).sessions).toHaveLength(0);
    // 2026-10-13 הוא יום שלישי
    const done = (await api().put(`/api/scholarships/cycles/${c.id}`).send({ startDate: '2026-10-13' }).expect(200)).body;
    expect(done.sessions).toHaveLength(53);
    expect(done.sessions.slice(0, 2).map((s: { date: string }) => s.date)).toEqual(['2026-10-13', '2026-10-20']);
    // שינוי תאריך אחר כך לא משנה ולא מכפיל את המפגשים הקיימים
    await api().put(`/api/scholarships/cycles/${c.id}`).send({ startDate: '2026-10-20' }).expect(200);
    expect((await detail(c.id)).sessions).toHaveLength(53);
  });

  it('תאריך התחלה שאינו ביום שנבחר מתחיל ביום הנבחר הראשון אחריו', async () => {
    const c = await cycle();
    const done = (await api().put(`/api/scholarships/cycles/${c.id}`).send({ weekday: 4, startDate: '2026-10-13' }).expect(200)).body;
    expect(done.sessions[0].date).toBe('2026-10-15');
  });

  it('משימה נרשמת עם תאריך הגדרה', async () => {
    const c = await cycle();
    const done = (await api().post(`/api/scholarships/cycles/${c.id}/tasks`).send({ name: 'סיכום', isGroup: false }).expect(200)).body;
    expect(done.tasks[0].definedDate).toBe(todayDateOnly());
  });

  it('מסך ראשי: רכז, מנהל תוכן וטבלת המחזורים', async () => {
    await api().put('/api/scholarships/settings').send({ coordinatorName: 'רכזת בדויה', contentManagerName: 'מנהל תוכן בדוי' }).expect(200);
    await cycle();
    const main = (await api().get('/api/scholarships').expect(200)).body;
    expect(main).toMatchObject({ coordinatorName: 'רכזת בדויה', contentManagerName: 'מנהל תוכן בדוי' });
    expect(main.rejectionReasons).toEqual(['חוסר התאמה']);
    expect(main.cycles).toHaveLength(1);
  });
});

describe('מרצים ומפגשים', () => {
  it('רשימת המרצים לבחירה: שם בלבד, בלי ספקי טיפול, גם למי שאין לו גישה לספקים', async () => {
    const v = await lecturer();
    await prisma.vendor.create({ data: { name: 'מטפל בדוי', kind: 'THERAPIST' } });
    process.env.AUTH_DISABLED = '0';
    await ensureDefaultUsers();
    const u = await prisma.appUser.findFirstOrThrow({ where: { role: 'WORKSHOP_MANAGER' } });
    const list = (await api().get('/api/scholarships/lecturer-options').set('x-demo-user', String(u.id)).expect(200)).body;
    expect(list).toEqual([{ id: v.id, name: 'מרצה בדוי' }]);
  });

  it('המפגש מקבל את מחיר המרצה, ושינוי תעריף משפיע רק קדימה', async () => {
    const c = await cycle(); const v = await lecturer();
    const withL = (await api().post(`/api/scholarships/cycles/${c.id}/lecturers`).send({ vendorId: v.id, pricePerSession: 300 }).expect(200)).body;
    const [past, future] = await addSessions(c.id, [{ date: addDays(todayDateOnly(), -7), vendorId: v.id }, { date: addDays(todayDateOnly(), 7), vendorId: v.id }]);
    expect(past.price).toBe(300);
    await api().put(`/api/scholarships/lecturers/${withL.lecturers[0].id}`).send({ pricePerSession: 400 }).expect(200);
    const sessions = (await detail(c.id)).sessions;
    expect(sessions.find((s: { id: number }) => s.id === past.id).price).toBe(300);
    expect(sessions.find((s: { id: number }) => s.id === future.id).price).toBe(400);
  });

  it('אפשר לשנות מועד ידנית, ולמחוק רק מפגש שעוד לא סומנה בו נוכחות', async () => {
    const c = await cycle();
    const [a, b] = await addSessions(c.id, [{ date: '2026-10-01' }, { date: '2026-10-08' }]);
    await api().put(`/api/scholarships/sessions/${a.id}`).send({ date: '2026-10-02', topic: 'פתיחה' }).expect(200);
    await attend(a.id, []).expect(200);
    await api().delete(`/api/scholarships/sessions/${a.id}`).expect(409);
    await api().delete(`/api/scholarships/sessions/${b.id}`).expect(200);
    expect((await detail(c.id)).sessions).toMatchObject([{ id: a.id, date: '2026-10-02', topic: 'פתיחה' }]);
  });
});

describe('מועמדות', () => {
  it('הגשה שולחת אישור קבלה, ומוצגת כממתינה לטיפול', async () => {
    const c = await cycle(); const m = await member();
    await candidate(c.id, m.id).expect(201);
    await candidate(c.id, m.id).expect(409);
    const d = await detail(c.id);
    expect(d.pendingCandidates).toBe(1);
    expect(d.candidates[0]).toMatchObject({ status: 'NEW', fullName: 'סטודנט1 בדוי' });
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'scholarship.received' } })).toBe(1);
  });

  it('ראיון, ואז קבלה: נוצר משתתף ונשלחת הודעה', async () => {
    const c = await cycle(); const m = await member();
    const cand = (await candidate(c.id, m.id).expect(201)).body;
    await api().put(`/api/scholarships/candidates/${cand.id}`).send({ status: 'INTERVIEW', interviewDate: '2026-09-01', interviewer: 'מראיין בדוי', interviewNote: 'מתאים' }).expect(200);
    await api().post(`/api/scholarships/candidates/${cand.id}/accept`).send({ participation: 'WINTER' }).expect(200);
    const d = await detail(c.id);
    expect(d.participants).toMatchObject([{ memberId: m.id, participation: 'WINTER', status: 'ACTIVE' }]);
    expect(d.candidates[0]).toMatchObject({ status: 'ACCEPTED', interviewer: 'מראיין בדוי' });
    expect(d.pendingCandidates).toBe(0);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'scholarship.accepted' } })).toBe(1);
  });

  it('דחייה מחייבת סיבה, והסיבה מופיעה בהודעה', async () => {
    const c = await cycle(); const m = await member();
    const cand = (await candidate(c.id, m.id).expect(201)).body;
    await api().post(`/api/scholarships/candidates/${cand.id}/reject`).send({}).expect(400);
    await api().post(`/api/scholarships/candidates/${cand.id}/reject`).send({ reason: 'חוסר התאמה' }).expect(200);
    const msg = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'scholarship.rejected' } });
    expect(msg.body).toContain('חוסר התאמה');
    await api().post(`/api/scholarships/candidates/${cand.id}/accept`).send({ participation: 'FULL' }).expect(409);
  });

  it('חבר מורחק לא יכול להגיש מועמדות', async () => {
    const c = await cycle(); const m = await member({ status: 'REMOVED_PERMANENT' });
    await candidate(c.id, m.id).expect(409);
  });

  it('מקסימום שנה וחצי: אחרי שנה וחצי אי אפשר להתקבל שוב', async () => {
    const m = await member();
    await participant((await cycle({ year: 2025 })).id, m.id, 'FULL');
    await participant((await cycle({ year: 2026 })).id, m.id, 'WINTER');
    const third = (await candidate((await cycle({ year: 2027 })).id, m.id).expect(201)).body;
    const res = await api().post(`/api/scholarships/candidates/${third.id}/accept`).send({ participation: 'SUMMER' }).expect(409);
    expect(res.body.error.message).toContain('שנה וחצי');
  });

  it('שתי שנים מלאות חורגות מהמקסימום', async () => {
    const m = await member();
    await participant((await cycle({ year: 2025 })).id, m.id, 'FULL');
    const second = (await candidate((await cycle({ year: 2026 })).id, m.id).expect(201)).body;
    await api().post(`/api/scholarships/candidates/${second.id}/accept`).send({ participation: 'FULL' }).expect(409);
  });
});

describe('נוכחות וזכאות', () => {
  it('סימון נוכחות מחשב את המלגה החודשית, את דוח הזכאות ואת כרטיס החבר', async () => {
    const c = await cycle();
    const a = await member(); const b = await member();
    const pa = await participant(c.id, a.id); const pb = await participant(c.id, b.id);
    const sessions = await addSessions(c.id, ['2025-03-03', '2025-03-10', '2025-03-17'].map((date) => ({ date })));
    await attend(sessions[0].id, [pa.id, pb.id]).expect(200);
    await attend(sessions[1].id, [pa.id, pb.id]).expect(200);
    await attend(sessions[2].id, [pa.id]).expect(200);
    const d = await detail(c.id);
    const of = (id: number) => d.participants.find((p: { id: number }) => p.id === id).eligibility;
    expect(of(pa.id)).toMatchObject({ attended: 3, held: 3, percent: 100, total: 600 });
    expect(of(pb.id)).toMatchObject({ attended: 2, held: 3, percent: 67, total: 400 });
    const report = (await api().get('/api/scholarships/report?month=2025-03').expect(200)).body;
    expect(report.total).toBe(1000);
    expect(report.rows.map((r: { amount: number }) => r.amount).sort()).toEqual([400, 600]);
    const card = (await api().get(`/api/members/${a.id}/scholarships`).expect(200)).body;
    expect(card[0]).toMatchObject({ cycleName: 'נופל וקם', participation: 'FULL', total: 600 });
  });

  it('אי אפשר לסמן נוכחות למי שלא משתתף במחזור', async () => {
    const c = await cycle(); const other = await cycle({ year: 2028 });
    const p = await participant(other.id, (await member()).id);
    const [s] = await addSessions(c.id, [{ date: '2025-03-03' }]);
    await attend(s.id, [p.id]).expect(400);
  });

  it('משימה עם בונוס נוספת לזכאות של מי שהגיש', async () => {
    const c = await cycle(); const p = await participant(c.id, (await member()).id);
    const withTask = (await api().post(`/api/scholarships/cycles/${c.id}/tasks`).send({ name: 'עבודת סיכום', isGroup: false, bonusAmount: 150 }).expect(200)).body;
    await api().put(`/api/scholarships/tasks/${withTask.tasks[0].id}/submissions`).send({ participantIds: [p.id] }).expect(200);
    const d = await detail(c.id);
    expect(d.tasks[0].submittedIds).toEqual([p.id]);
    expect(d.participants[0].eligibility.total).toBe(150);
  });

  it('הוצאה ידנית של משתתף, וסיכום עלויות המחזור', async () => {
    const c = await cycle(); const v = await lecturer();
    await api().post(`/api/scholarships/cycles/${c.id}/lecturers`).send({ vendorId: v.id, pricePerSession: 300 }).expect(200);
    const p = await participant(c.id, (await member()).id);
    const [s] = await addSessions(c.id, [{ date: '2025-03-03', vendorId: v.id }]);
    await attend(s.id, [p.id]).expect(200);
    expect((await detail(c.id)).costs).toMatchObject({ sessions: 300, scholarships: 200, cohesion: 0, refreshments: 0, misc: 0, total: 500 });
    const out = (await api().put(`/api/scholarships/participants/${p.id}`).send({ status: 'LEFT' }).expect(200)).body;
    expect(out.participants[0]).toMatchObject({ status: 'LEFT', leftAt: todayDateOnly() });
  });
});

describe('הרשאות', () => {
  it('אחות בלי גישה, מנהלת כספים צופה בדוח ולא עורכת', async () => {
    process.env.AUTH_DISABLED = '0';
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const as = (role: string) => String(users.find((u) => u.role === role)!.id);
    await api().get('/api/scholarships').set('x-demo-user', as('NURSE')).expect(403);
    await api().get('/api/scholarships/report?month=2025-03').set('x-demo-user', as('FINANCE_MANAGER')).expect(200);
    await api().post('/api/scholarships/cycles').set('x-demo-user', as('FINANCE_MANAGER')).send({ name: 'א', year: 2027 }).expect(403);
    await api().post('/api/scholarships/cycles').set('x-demo-user', as('WORKSHOP_MANAGER')).send({ name: 'א', year: 2027 }).expect(201);
    const m = await member();
    await api().get(`/api/members/${m.id}/scholarships`).set('x-demo-user', as('NURSE')).expect(403);
  });
});
