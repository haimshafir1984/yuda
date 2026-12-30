/**
 * תכנית "אלו לאלו" (האפיון הסגור): תכנית גג ומחזורים שנתיים, בדומה לתכנית המלגות אבל קצרה יותר.
 * מתקיימת פעם בשנה, הרשמה בהגשת מועמדות, עד 40 מקומות. בהקמת מחזור מגדירים: גובה המלגה (ברירת מחדל 1200),
 * כמה יורד על כל היעדרות, ומספר מפגשים. המלגה מחושבת בכל קריאה מהנוכחות ואינה נשמרת.
 * נוכחות מסומנת ידנית עד שיחובר שעון טביעת האצבע.
 */
import { Member } from '@prisma/client';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { assertNotOnProbation } from './probationService';
import { questionDto, questionInclude } from './mutualQuestions';

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').refine((s) => !Number.isNaN(parseDateOnly(s).getTime()) && toDateOnly(parseDateOnly(s)) === s, 'תאריך לא תקין');
const money = z.number({ invalid_type_error: 'יש להזין סכום' }).min(0, 'סכום לא תקין').max(100_000, 'סכום לא תקין');
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));

export const DEFAULT_AMOUNT = 1200;
export const DEFAULT_CAPACITY = 40;

export const cycleCreateSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם למחזור').max(120),
  year: z.number({ required_error: 'יש להזין שנה' }).int().min(2000).max(2100),
  scholarshipAmount: money.default(DEFAULT_AMOUNT),
  deductionPerAbsence: money.default(0),
  plannedSessions: z.number({ required_error: 'יש להזין מספר מפגשים' }).int().min(1, 'יש להזין מספר מפגשים').max(100),
  capacity: z.number().int().min(1).max(500).default(DEFAULT_CAPACITY),
  startDate: dateField.nullish(),
});
export const cycleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  year: z.number().int().min(2000).max(2100),
  scholarshipAmount: money,
  deductionPerAbsence: money,
  plannedSessions: z.number().int().min(1).max(100),
  capacity: z.number().int().min(1).max(500),
  startDate: dateField.nullish(),
  status: z.enum(['UPCOMING', 'RUNNING', 'FINISHED']),
  registrationOpen: z.boolean(),
  sitePublished: z.boolean(),
  registrationOpensAt: dateField.nullish(),
  applyUntil: dateField.nullish(),
  closedNote: text(300),
  applyNote: text(4000),
  subtitle: text(150),
  shortDescription: text(400),
  richDescription: text(8000),
  audienceNote: text(150),
  uniqueTrait1: text(150),
  uniqueTrait2: text(150),
}).partial();
export const sessionsSchema = z.object({ dates: z.array(dateField).min(1, 'יש להוסיף לפחות מועד אחד').max(100), topic: text(300) });
export const sessionUpdateSchema = z.object({ date: dateField, topic: text(300), held: z.boolean().nullable() }).partial();
export const attendanceSchema = z.object({ held: z.boolean(), participantIds: z.array(z.number().int().positive()).default([]) });
export const candidateSchema = z.object({ memberId: z.number({ required_error: 'יש לבחור חבר' }).int().positive(), answers: text(3000) });
export const rejectSchema = z.object({ reason: z.string({ required_error: 'יש לבחור סיבת דחייה' }).trim().min(1, 'יש לבחור סיבת דחייה').max(200) });
export const REJECTION_REASONS = ['המחזור התמלא', 'לא מתאים לתכנית', 'לא ענה / לא התייצב', 'אחר'];

const fullName = (m: Pick<Member, 'firstName' | 'lastName'>) => `${m.firstName} ${m.lastName}`;
const full = {
  sessions: { include: { attendance: true }, orderBy: [{ date: 'asc' as const }, { id: 'asc' as const }] },
  candidates: { include: { member: true }, orderBy: { id: 'asc' as const } },
  participants: { include: { member: true, attendance: true }, orderBy: { id: 'asc' as const } },
};
type Cycle = NonNullable<Awaited<ReturnType<typeof load>>>;

async function load(id: number) {
  return prisma.mutualCycle.findUnique({ where: { id }, include: full });
}
async function need(id: number) {
  const c = await load(id);
  if (!c) throw notFound('המחזור');
  return c;
}

/** מלגה: המלגה השנתית פחות ניכוי על כל היעדרות במפגשים שהתקיימו. לא יורדת מתחת לאפס */
export function grantFor(c: { scholarshipAmount: number; deductionPerAbsence: number }, held: number, attended: number) {
  const absences = Math.max(0, held - attended);
  return { absences, amount: Math.max(0, c.scholarshipAmount - absences * c.deductionPerAbsence) };
}

function participantRows(c: Cycle) {
  return c.participants.map((p) => {
    // מי שעזב נספר עד תאריך העזיבה
    const sessions = c.sessions.filter((s) => s.held === true && (!p.leftAt || s.date <= p.leftAt));
    const attended = sessions.filter((s) => s.attendance.some((a) => a.participantId === p.id)).length;
    const g = grantFor(c, sessions.length, attended);
    return { id: p.id, memberId: p.memberId, fullName: fullName(p.member), status: p.status, leftAt: p.leftAt, held: sessions.length, attended, absences: g.absences, scholarship: g.amount };
  });
}

function detail(c: Cycle) {
  const active = c.participants.filter((p) => p.status === 'ACTIVE').length;
  const today = todayDateOnly();
  return {
    id: c.id, name: c.name, year: c.year, status: c.status, scholarshipAmount: c.scholarshipAmount, deductionPerAbsence: c.deductionPerAbsence,
    plannedSessions: c.plannedSessions, capacity: c.capacity, registrationOpen: c.registrationOpen, sitePublished: c.sitePublished, startDate: c.startDate, endDate: c.endDate,
    content: {
      subtitle: c.subtitle, shortDescription: c.shortDescription, richDescription: c.richDescription, audienceNote: c.audienceNote, uniqueTrait1: c.uniqueTrait1, uniqueTrait2: c.uniqueTrait2,
      registrationOpensAt: c.registrationOpensAt, applyUntil: c.applyUntil, closedNote: c.closedNote, applyNote: c.applyNote,
    },
    activeParticipants: active, freePlaces: Math.max(0, c.capacity - active), rejectionReasons: REJECTION_REASONS,
    sessions: c.sessions.map((s) => ({ id: s.id, date: s.date, topic: s.topic, held: s.held, unmarked: s.held === null && s.date <= today, attendedIds: s.attendance.map((a) => a.participantId) })),
    candidates: c.candidates.map((x) => ({ id: x.id, memberId: x.memberId, fullName: fullName(x.member), status: x.status, submittedAt: toDateOnly(x.submittedAt)!, answers: x.answers, rejectionReason: x.rejectionReason, decidedByName: x.decidedByName })),
    participants: participantRows(c),
    totalScholarships: participantRows(c).reduce((n, p) => n + p.scholarship, 0),
  };
}

export async function main() {
  const cycles = await prisma.mutualCycle.findMany({ include: full, orderBy: [{ year: 'desc' }, { id: 'desc' }] });
  return {
    capacityDefault: DEFAULT_CAPACITY, amountDefault: DEFAULT_AMOUNT,
    cycles: cycles.map((c) => ({
      id: c.id, name: c.name, year: c.year, status: c.status, registrationOpen: c.registrationOpen, plannedSessions: c.plannedSessions, sessions: c.sessions.length,
      capacity: c.capacity, participants: c.participants.filter((p) => p.status === 'ACTIVE').length, newCandidates: c.candidates.filter((x) => x.status === 'NEW').length,
    })),
  };
}

export const cycleDetail = async (id: number) => detail(await need(id));

export async function createCycle(input: z.infer<typeof cycleCreateSchema>) {
  const c = await prisma.mutualCycle.create({
    data: { name: input.name, year: input.year, scholarshipAmount: input.scholarshipAmount, deductionPerAbsence: input.deductionPerAbsence, plannedSessions: input.plannedSessions, capacity: input.capacity, startDate: input.startDate ?? null },
  });
  return cycleDetail(c.id);
}

export async function updateCycle(id: number, input: z.infer<typeof cycleUpdateSchema>) {
  const c = await need(id);
  if (input.capacity !== undefined && input.capacity < c.participants.filter((p) => p.status === 'ACTIVE').length)
    throw new AppError(422, 'VALIDATION', 'מספר המקומות קטן ממספר המשתתפים הפעילים', { fields: { capacity: 'מספר המקומות קטן ממספר המשתתפים הפעילים' } });
  const finishing = input.status === 'FINISHED' && c.status !== 'FINISHED';
  // לא מפרסמים מחזור בלי תוכן לאתר
  if ((input.registrationOpen === true && !c.registrationOpen) || (input.sitePublished === true && !c.sitePublished)) {
    const short = input.shortDescription !== undefined ? input.shortDescription : c.shortDescription;
    const rich = input.richDescription !== undefined ? input.richDescription : c.richDescription;
    if (!short || !rich) throw new AppError(409, 'CONTENT_MISSING', 'לפני הפרסום יש להשלים בלשונית "תוכן לאתר" את התיאור הקצר ואת התיאור המעוצב');
  }
  await prisma.mutualCycle.update({
    where: { id },
    data: {
      ...input, startDate: input.startDate === undefined ? undefined : input.startDate,
      ...(input.registrationOpen === true ? { sitePublished: true } : {}), ...(input.sitePublished === false ? { registrationOpen: false } : {}),
      ...(finishing ? { endDate: todayDateOnly(), registrationOpen: false } : {}), ...(input.status && input.status !== 'FINISHED' ? { endDate: null } : {}),
    },
  });
  return cycleDetail(id);
}

/* ---------- מפגשים ונוכחות ---------- */

export async function addSessions(cycleId: number, input: z.infer<typeof sessionsSchema>) {
  await need(cycleId);
  const have = new Set((await prisma.mutualSession.findMany({ where: { cycleId } })).map((s) => s.date));
  const dates = [...new Set(input.dates)].filter((d) => !have.has(d));
  await prisma.mutualSession.createMany({ data: dates.map((date) => ({ cycleId, date, topic: input.topic ?? null })) });
  return cycleDetail(cycleId);
}

export async function updateSession(id: number, input: z.infer<typeof sessionUpdateSchema>) {
  const s = await prisma.mutualSession.findUnique({ where: { id } });
  if (!s) throw notFound('המפגש');
  await prisma.mutualSession.update({ where: { id }, data: input });
  return cycleDetail(s.cycleId);
}

export async function deleteSession(id: number) {
  const s = await prisma.mutualSession.findUnique({ where: { id }, include: { attendance: true } });
  if (!s) throw notFound('המפגש');
  if (s.held !== null) throw new AppError(409, 'SESSION_MARKED', 'אי אפשר למחוק מפגש שכבר סומנה בו נוכחות');
  await prisma.mutualSession.delete({ where: { id } });
  return cycleDetail(s.cycleId);
}

/** סימון נוכחות במפגש: held=false (המפגש לא התקיים) מוחק את הנוכחות */
export async function markAttendance(sessionId: number, input: z.infer<typeof attendanceSchema>) {
  const s = await prisma.mutualSession.findUnique({ where: { id: sessionId } });
  if (!s) throw notFound('המפגש');
  const valid = await prisma.mutualParticipant.findMany({ where: { cycleId: s.cycleId, id: { in: input.participantIds } }, select: { id: true } });
  await prisma.$transaction([
    prisma.mutualAttendance.deleteMany({ where: { sessionId } }),
    prisma.mutualSession.update({ where: { id: sessionId }, data: { held: input.held } }),
    ...(input.held ? [prisma.mutualAttendance.createMany({ data: valid.map((p) => ({ sessionId, participantId: p.id })) })] : []),
  ]);
  return cycleDetail(s.cycleId);
}

/* ---------- מועמדים ומשתתפים ---------- */

/** הודעה לחבר דרך תיבת היוצאות. כישלון בשליחה לא מפיל את הפעולה */
async function notify(memberId: number, templateKey: 'mutual.received' | 'mutual.accepted' | 'mutual.rejected', cycle: { id: number; name: string; year: number }, vars: Record<string, string>) {
  try { await sendToMember({ memberId, templateKey, vars: { מחזור: `מחזור "${cycle.name}" ${cycle.year}`, ...vars }, related: { type: 'MUTUAL', id: cycle.id } }); } catch { /* ההודעה נשמרת בתיבת היוצאות, והפעולה עצמה כבר הצליחה */ }
}

export async function addCandidate(cycleId: number, input: z.infer<typeof candidateSchema>) {
  const c = await need(cycleId);
  if (c.status === 'FINISHED') throw new AppError(409, 'CYCLE_FINISHED', 'המחזור הסתיים');
  const m = await prisma.member.findUnique({ where: { id: input.memberId } });
  if (!m) throw notFound('החבר');
  await assertNotOnProbation(prisma, m.id);
  if (c.participants.some((p) => p.memberId === m.id)) throw new AppError(409, 'ALREADY_PARTICIPANT', 'החבר כבר משתתף במחזור');
  if (c.candidates.some((x) => x.memberId === m.id)) throw new AppError(409, 'ALREADY_CANDIDATE', 'החבר כבר הגיש מועמדות למחזור');
  await prisma.mutualCandidate.create({ data: { cycleId, memberId: m.id, answers: input.answers ?? null } });
  await notify(m.id, 'mutual.received', c, {});
  return cycleDetail(cycleId);
}

async function openCandidate(id: number) {
  const x = await prisma.mutualCandidate.findUnique({ where: { id } });
  if (!x) throw notFound('המועמד');
  if (x.status !== 'NEW') throw new AppError(409, 'ALREADY_DECIDED', 'כבר התקבלה החלטה לגבי המועמד');
  return x;
}

export async function acceptCandidate(id: number) {
  const x = await openCandidate(id);
  const c = await need(x.cycleId);
  if (c.status === 'FINISHED') throw new AppError(409, 'CYCLE_FINISHED', 'המחזור הסתיים');
  if (c.participants.filter((p) => p.status === 'ACTIVE').length >= c.capacity) throw new AppError(409, 'CYCLE_FULL', `המחזור מלא (${c.capacity} מקומות)`);
  await prisma.$transaction([
    prisma.mutualCandidate.update({ where: { id }, data: { status: 'ACCEPTED', decidedAt: new Date(), decidedByName: currentActorName() } }),
    prisma.mutualParticipant.create({ data: { cycleId: x.cycleId, memberId: x.memberId } }),
  ]);
  await notify(x.memberId, 'mutual.accepted', c, {});
  return cycleDetail(x.cycleId);
}

export async function rejectCandidate(id: number, input: z.infer<typeof rejectSchema>) {
  const x = await openCandidate(id);
  await prisma.mutualCandidate.update({ where: { id }, data: { status: 'REJECTED', rejectionReason: input.reason, decidedAt: new Date(), decidedByName: currentActorName() } });
  await notify(x.memberId, 'mutual.rejected', await need(x.cycleId), { סיבה: input.reason });
  return cycleDetail(x.cycleId);
}

export async function setParticipantStatus(id: number, active: boolean) {
  const p = await prisma.mutualParticipant.findUnique({ where: { id } });
  if (!p) throw notFound('המשתתף');
  if (active && p.status !== 'ACTIVE') {
    const c = await need(p.cycleId);
    if (c.participants.filter((x) => x.status === 'ACTIVE').length >= c.capacity) throw new AppError(409, 'CYCLE_FULL', `המחזור מלא (${c.capacity} מקומות)`);
  }
  await prisma.mutualParticipant.update({ where: { id }, data: { status: active ? 'ACTIVE' : 'LEFT', leftAt: active ? null : todayDateOnly() } });
  return cycleDetail(p.cycleId);
}

/* ---------- דוח חודשי וכרטיס חבר ---------- */

/** מלגות אלו לאלו מופיעות בריכוז החודשי רק בחודש שבו המחזור הסתיים (פעם בשנה) */
export async function monthlyRows(month: string) {
  const cycles = await prisma.mutualCycle.findMany({ where: { status: 'FINISHED', endDate: { startsWith: month } }, include: full });
  return cycles.flatMap((c) => participantRows(c).map((p) => ({
    memberId: p.memberId, fullName: p.fullName, cycleId: c.id, cycleName: `אלו לאלו: ${c.name} ${c.year}`, held: p.held, attended: p.attended, amount: p.scholarship, state: 'FINAL' as const,
  })));
}

export async function memberMutual(memberId: number) {
  if (!(await prisma.member.findUnique({ where: { id: memberId }, select: { id: true } }))) throw notFound('החבר');
  const cycles = await prisma.mutualCycle.findMany({ where: { participants: { some: { memberId } } }, include: full, orderBy: { year: 'desc' } });
  return cycles.map((c) => {
    const p = participantRows(c).find((x) => x.memberId === memberId)!;
    return { cycleId: c.id, cycleName: c.name, year: c.year, cycleStatus: c.status, status: p.status, held: p.held, attended: p.attended, absences: p.absences, scholarship: p.scholarship };
  });
}

/* ---------- האתר: מחזורים והגשת מועמדות ---------- */

const takesApplications = (c: { registrationOpen: boolean; status: string }) => c.registrationOpen && c.status !== 'FINISHED';

/** מה שמותר להציג לציבור: מחזור שפורסם באתר או שההרשמה אליו פתוחה. status: SOON | OPEN | RUNNING | FINISHED */
export async function publicCycles() {
  const cycles = await prisma.mutualCycle.findMany({
    where: { OR: [{ sitePublished: true }, { registrationOpen: true }] },
    include: { questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude } },
    orderBy: [{ year: 'asc' }, { id: 'asc' }],
  });
  return cycles.map((c) => ({
    id: c.id, name: c.name, year: c.year, startDate: c.startDate,
    status: takesApplications(c) ? 'OPEN' : c.status === 'FINISHED' ? 'FINISHED' : c.status === 'RUNNING' ? 'RUNNING' : 'SOON',
    registrationOpensAt: c.registrationOpensAt, closedNote: c.closedNote, applyUntil: c.applyUntil, seats: c.capacity, applyNote: c.applyNote,
    plannedSessions: c.plannedSessions, scholarshipAmount: c.scholarshipAmount,
    questions: c.questions.map(questionDto),
    subtitle: c.subtitle, shortDescription: c.shortDescription, richDescription: c.richDescription, audienceNote: c.audienceNote, uniqueTrait1: c.uniqueTrait1, uniqueTrait2: c.uniqueTrait2,
  }));
}

/** האם המחזור מקבל כרגע מועמדויות. זורק אם לא */
export async function assertTakesApplications(cycleId: number) {
  const c = await prisma.mutualCycle.findUnique({ where: { id: cycleId } });
  if (!c || c.hiddenAt) throw notFound('המחזור');
  if (!takesApplications(c)) throw new AppError(409, 'REGISTRATION_CLOSED', 'ההרשמה למחזור זה סגורה');
  return c;
}
