/**
 * תכנית המלגות לסטודנטים: מחזורים שנתיים, מרצים, מפגשים וימי גיבוש, מועמדים, משתתפים, נוכחות ומשימות.
 * הזכאות למלגה מחושבת בכל קריאה מהנוכחות (scholarshipCalc), ולא נשמרת.
 * נוכחות מסומנת ידנית עד שיחובר שעון טביעת האצבע.
 */
import { assertNotOnProbation } from './probationService';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { addDays, parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { expensesWhere, seesFinance } from './expenseService';
import { monthlyRows as mutualMonthlyRows } from './mutualService';
import { eligibility, Participation } from './scholarshipCalc';

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').refine((s) => !Number.isNaN(parseDateOnly(s).getTime()) && toDateOnly(parseDateOnly(s)) === s, 'תאריך לא תקין');
const timeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'שעה לא תקינה').nullish();
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
const id = z.number().int().positive();
const money = z.number().min(0).max(1_000_000);
const participation = z.enum(['FULL', 'WINTER', 'SUMMER']);

const cycleFields = {
  name: z.string().trim().min(1, 'יש להזין שם למחזור').max(120),
  year: z.number({ required_error: 'יש להזין שנה' }).int().min(2000).max(2100),
  weekday: z.number().int().min(0).max(6).nullish(),
  startDate: dateField.nullish(),
  nationalInsurance: z.boolean().optional(),
};
export const cycleCreateSchema = z.object(cycleFields);
export const cycleUpdateSchema = z.object({
  ...cycleFields,
  marketingUrl: z.string().trim().max(500).regex(/^(https?:\/\/.+)?$/, 'קישור חייב להתחיל ב-http').nullish().transform((v) => (v === undefined ? undefined : v || null)),
  status: z.enum(['UPCOMING', 'RUNNING', 'FINISHED']),
  registrationOpen: z.boolean(),
  sitePublished: z.boolean(),
  registrationOpensAt: dateField.nullish(),
  applyUntil: dateField.nullish(),
  closedNote: text(300),
  applyNote: text(4000),
  seats: z.number().int().min(0).max(100000).nullish(),
  subtitle: text(150),
  shortDescription: text(400),
  richDescription: text(8000),
  audienceNote: text(150),
  uniqueTrait1: text(150),
  uniqueTrait2: text(150),
  bonusMinPercent: z.number().int().min(1).max(100).nullish(),
  bonusAmount: money.nullish(),
}).partial();
export const settingsSchema = z.object({
  coordinatorName: text(120),
  contentManagerName: text(120),
  rejectionReasons: z.array(z.string().trim().min(1).max(120)).min(1, 'צריך לפחות סיבת דחייה אחת').max(30).optional(),
});
export const lecturerSchema = z.object({ vendorId: id, pricePerSession: money });
export const lecturerUpdateSchema = z.object({ pricePerSession: money });
const sessionFields = {
  date: dateField,
  kind: z.enum(['STUDY', 'BONDING']).optional(),
  name: text(120),
  startTime: timeField,
  endTime: timeField,
  topic: text(300),
  vendorId: id.nullish(),
};
export const sessionsSchema = z.object({ sessions: z.array(z.object(sessionFields)).min(1).max(120) });
export const sessionUpdateSchema = z.object({ ...sessionFields, paid: z.boolean() }).partial();
export const attendanceSchema = z.object({ held: z.boolean(), presentParticipantIds: z.array(id).max(500) });
export const candidateSchema = z.object({ memberId: id, answers: text(4000) });
export const candidateUpdateSchema = z.object({ status: z.enum(['NEW', 'INTERVIEW']), interviewDate: dateField.nullish(), interviewer: text(120), interviewNote: text(2000) }).partial();
export const acceptSchema = z.object({ participation });
export const rejectSchema = z.object({ reason: z.string({ required_error: 'יש לבחור סיבת דחייה' }).trim().min(1, 'יש לבחור סיבת דחייה').max(120) });
export const participantUpdateSchema = z.object({ status: z.enum(['ACTIVE', 'LEFT']), participation }).partial();
export const taskSchema = z.object({ name: z.string().trim().min(1, 'יש להזין שם משימה').max(120), description: text(1000), isGroup: z.boolean(), bonusAmount: money.nullish() });
export const submissionsSchema = z.object({ participantIds: z.array(id).max(500) });
export const reportSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'חודש לא תקין') });

/* ---------- הגדרות התכנית ---------- */

const SETTINGS_KEY = 'scholarship.program';
const DEFAULT_SETTINGS = { coordinatorName: null as string | null, contentManagerName: null as string | null, rejectionReasons: ['חוסר התאמה'] };

async function getSettings(): Promise<typeof DEFAULT_SETTINGS> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
  return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.value) : {}) };
}

export async function updateSettings(input: z.infer<typeof settingsSchema>) {
  const value = JSON.stringify({ ...(await getSettings()), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) });
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
  return main();
}

/* ---------- טעינה וחישוב ---------- */

const full = {
  lecturers: { include: { vendor: { select: { name: true } } }, orderBy: { id: 'asc' as const } },
  sessions: { include: { vendor: { select: { name: true } }, attendance: true }, orderBy: [{ date: 'asc' as const }, { id: 'asc' as const }] },
  candidates: { include: { member: { select: { firstName: true, lastName: true, phone: true } } }, orderBy: { submittedAt: 'asc' as const } },
  participants: { include: { member: { select: { firstName: true, lastName: true, phone: true } } }, orderBy: { id: 'asc' as const } },
  tasks: { include: { submissions: true }, orderBy: { id: 'asc' as const } },
};
const findCycle = (cycleId: number) => prisma.scholarshipCycle.findUnique({ where: { id: cycleId }, include: full });
type Cycle = NonNullable<Awaited<ReturnType<typeof findCycle>>>;

async function loadCycle(cycleId: number): Promise<Cycle> {
  const c = await findCycle(cycleId);
  if (!c) throw notFound('המחזור');
  return c;
}

/** "מתקיים כעת" נקבע ידנית, או לבד כשהגיע תאריך המפגש הראשון */
function statusOf(c: { status: string; sessions: { date: string }[] }) {
  if (c.status === 'UPCOMING' && c.sessions.some((s) => s.date <= todayDateOnly())) return 'RUNNING';
  return c.status;
}

function eligibilityOf(c: Cycle, p: Cycle['participants'][number]) {
  return eligibility({
    participation: p.participation as Participation,
    leftAt: p.leftAt,
    today: todayDateOnly(),
    finished: c.status === 'FINISHED',
    sessions: c.sessions.map((s) => ({ id: s.id, date: s.date, kind: s.kind as 'STUDY' | 'BONDING', held: s.held })),
    attended: new Set(c.sessions.filter((s) => s.attendance.some((a) => a.participantId === p.id)).map((s) => s.id)),
    taskBonuses: c.tasks.filter((t) => t.bonusAmount && t.submissions.some((s) => s.participantId === p.id)).map((t) => ({ name: t.name, amount: t.bonusAmount! })),
    bonus: c.bonusMinPercent && c.bonusAmount ? { minPercent: c.bonusMinPercent, amount: c.bonusAmount } : null,
  });
}

/** כמה מפגשים שהתקיימו ברצף (מהאחרון אחורה) המשתתף לא הגיע אליהם. 3 ומעלה: התראה לרכזי התכנית */
export function missedInRow(c: Cycle, participantId: number) {
  const held = c.sessions.filter((s) => s.held === true).sort((a, b) => b.date.localeCompare(a.date));
  let n = 0;
  for (const s of held) {
    if (s.attendance.some((a) => a.participantId === participantId)) break;
    n += 1;
  }
  return n;
}

const fullName = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;

function basics(c: Cycle) {
  return {
    id: c.id, name: c.name, year: c.year, weekday: c.weekday, startDate: c.startDate, endDate: c.endDate,
    status: statusOf(c), nationalInsurance: c.nationalInsurance, marketingUrl: c.marketingUrl,
    bonusMinPercent: c.bonusMinPercent, bonusAmount: c.bonusAmount, registrationOpen: c.registrationOpen, sitePublished: c.sitePublished,
    content: { registrationOpensAt: c.registrationOpensAt, closedNote: c.closedNote, applyUntil: c.applyUntil, seats: c.seats, applyNote: c.applyNote, subtitle: c.subtitle, shortDescription: c.shortDescription, richDescription: c.richDescription, audienceNote: c.audienceNote, uniqueTrait1: c.uniqueTrait1, uniqueTrait2: c.uniqueTrait2 },
    studySessionsHeld: c.sessions.filter((s) => s.kind === 'STUDY' && s.held).length,
    participantCounts: {
      full: c.participants.filter((p) => p.status === 'ACTIVE' && p.participation === 'FULL').length,
      winter: c.participants.filter((p) => p.status === 'ACTIVE' && p.participation === 'WINTER').length,
      summer: c.participants.filter((p) => p.status === 'ACTIVE' && p.participation === 'SUMMER').length,
    },
    pendingCandidates: c.candidates.filter((x) => x.status === 'NEW' || x.status === 'INTERVIEW').length,
  };
}

/** הוצאות שנרשמו באזור הכספים ושויכו למחזור, לפי הסוג שנבחר בהזנה */
async function cycleExpenses(cycleId: number) {
  const items = (await expensesWhere({ cycleId })).filter((i) => i.status !== 'CANCELLED');
  const sum = (list: typeof items) => Math.round(list.reduce((n, i) => n + (i.amount ?? 0), 0) * 100) / 100;
  const cohesion = items.filter((i) => i.cycleKind === 'COHESION');
  return {
    items,
    cohesion: sum(cohesion),
    refreshments: sum(items.filter((i) => i.cycleKind === 'REFRESHMENTS')),
    misc: sum(items.filter((i) => i.cycleKind === 'MISC')),
    perDay: new Map(cohesion.map((i) => i.cycleSessionId!).map((sid) => [sid, sum(cohesion.filter((i) => i.cycleSessionId === sid))])),
  };
}

export async function cycleDetail(cycleId: number) {
  const c = await loadCycle(cycleId);
  const exp = await cycleExpenses(cycleId);
  const finance = seesFinance();
  const participants = c.participants.map((p) => ({
    id: p.id, memberId: p.memberId, fullName: fullName(p.member), phone: p.member.phone,
    participation: p.participation, status: p.status, leftAt: p.leftAt, acceptedAt: p.acceptedAt.toISOString(),
    eligibility: eligibilityOf(c, p),
    missedInRow: p.status === 'ACTIVE' ? missedInRow(c, p.id) : 0,
  }));
  return {
    ...basics(c),
    lecturers: c.lecturers.map((l) => ({ id: l.id, vendorId: l.vendorId, name: l.vendor.name, pricePerSession: l.pricePerSession })),
    sessions: c.sessions.map((s) => ({
      id: s.id, kind: s.kind, name: s.name, date: s.date, startTime: s.startTime, endTime: s.endTime, topic: s.topic,
      vendorId: s.vendorId, lecturerName: s.vendor?.name ?? null, price: s.price, held: s.held, paid: s.paid,
      expensesTotal: s.kind === 'BONDING' ? exp.perDay.get(s.id) ?? 0 : null,
      presentIds: s.attendance.map((a) => a.participantId),
    })),
    candidates: c.candidates.map((x) => ({
      id: x.id, memberId: x.memberId, fullName: fullName(x.member), phone: x.member.phone, answers: x.answers, status: x.status,
      submittedAt: x.submittedAt.toISOString(), interviewDate: x.interviewDate, interviewer: x.interviewer, interviewNote: x.interviewNote,
      rejectionReason: x.rejectionReason, decidedByName: x.decidedByName,
    })),
    participants,
    tasks: c.tasks.map((t) => ({ id: t.id, name: t.name, description: t.description, isGroup: t.isGroup, bonusAmount: t.bonusAmount, definedDate: t.definedDate, submittedIds: t.submissions.map((s) => s.participantId) })),
    // מפגשי הלימוד והמלגות נסכמים אוטומטית. ימי גיבוש, כיבוד ושונות מוזנים באזור הכספים ומשויכים למחזור
    costs: (() => {
      const sessions = c.sessions.filter((s) => s.held).reduce((n, s) => n + (s.price ?? 0), 0);
      const scholarships = participants.reduce((n, p) => n + p.eligibility.total, 0);
      const total = Math.round((sessions + scholarships + exp.cohesion + exp.refreshments + exp.misc) * 100) / 100;
      return { sessions, scholarships, cohesion: exp.cohesion, refreshments: exp.refreshments, misc: exp.misc, total };
    })(),
    // שורות ההוצאה עצמן רק למי שרואה כספים
    expenses: finance ? exp.items : [],
  };
}

export async function main() {
  const [settings, cycles, reminders] = await Promise.all([
    getSettings(),
    prisma.scholarshipCycle.findMany({ include: full, orderBy: [{ year: 'desc' }, { id: 'desc' }] }),
    pendingReminders(),
  ]);
  return {
    ...settings,
    cycles: cycles.map(basics),
    reminderRequests: reminders.map((r) => ({ id: r.id, memberId: r.memberId, fullName: fullName(r.member), requestedAt: r.requestedAt.toISOString() })),
  };
}

/* ---------- מחזורים ---------- */

export async function createCycle(input: z.infer<typeof cycleCreateSchema>) {
  const c = await prisma.scholarshipCycle.create({ data: input });
  return cycleDetail(c.id);
}

export async function updateCycle(cycleId: number, input: z.infer<typeof cycleUpdateSchema>) {
  const c = await loadCycle(cycleId);
  const finishing = input.status === 'FINISHED' && c.status !== 'FINISHED';
  const reopening = input.status && input.status !== 'FINISHED' && c.status === 'FINISHED';
  // לא מפרסמים מחזור בלי תוכן לאתר
  if ((input.registrationOpen === true && !c.registrationOpen) || (input.sitePublished === true && !c.sitePublished)) {
    const short = input.shortDescription !== undefined ? input.shortDescription : c.shortDescription;
    const rich = input.richDescription !== undefined ? input.richDescription : c.richDescription;
    if (!short || !rich) throw new AppError(409, 'CONTENT_MISSING', 'לפני הפרסום יש להשלים בלשונית "תוכן לאתר" את התיאור הקצר ואת התיאור המעוצב');
  }
  await prisma.scholarshipCycle.update({ where: { id: cycleId }, data: { ...input, ...(input.registrationOpen === true ? { sitePublished: true } : {}), ...(input.sitePublished === false ? { registrationOpen: false } : {}), ...(finishing ? { endDate: todayDateOnly(), registrationOpen: false } : {}), ...(reopening ? { endDate: null } : {}) } });
  // כשנקבעים יום ותאריך התחלה ועדיין אין מפגשים, נוצרת רשימת מפגשים שבועית. מפגשים קיימים לא משתנים
  if ((input.weekday !== undefined || input.startDate !== undefined) && !c.sessions.length) await createWeeklySessions(cycleId);
  return cycleDetail(cycleId);
}

/** מפגש בכל שבוע ביום שנבחר, מהתאריך הראשון ביום הזה שאינו לפני תאריך ההתחלה, ולאורך שנה */
async function createWeeklySessions(cycleId: number) {
  const c = await loadCycle(cycleId);
  if (c.weekday === null || !c.startDate) return;
  const dayOf = (date: string) => parseDateOnly(date).getUTCDay();
  let first = c.startDate;
  while (dayOf(first) !== c.weekday) first = addDays(first, 1);
  const end = addDays(c.startDate, 365);
  const vendorId = c.lecturers.length === 1 ? c.lecturers[0].vendorId : null;
  const price = rateOf(c, vendorId);
  const data: { cycleId: number; date: string; kind: string; vendorId: number | null; price: number | null }[] = [];
  for (let d = first; d < end; d = addDays(d, 7)) data.push({ cycleId, date: d, kind: 'STUDY', vendorId, price });
  await prisma.scholarshipSession.createMany({ data });
}

/** מפגש בכל שבוע, באותו יום, מתאריך ההתחלה ולאורך שנה. המנהל מוחק ומזיז לפי הצורך */
export async function sessionSuggestions(cycleId: number) {
  const c = await loadCycle(cycleId);
  if (!c.startDate) throw new AppError(400, 'VALIDATION', 'כדי להציע מועדים צריך להגדיר תאריך התחלה');
  const end = addDays(c.startDate, 365);
  const dates: string[] = [];
  for (let d = c.startDate; d < end; d = addDays(d, 7)) dates.push(d);
  return dates;
}

/* ---------- מרצים ומפגשים ---------- */

/** לבחירת מרצה: שם ומזהה בלבד, כי לרכזי פעילות אין גישה לאזור הספקים. ספקי טיפול לא מוצגים */
export const lecturerOptions = () => prisma.vendor.findMany({ where: { kind: 'REGULAR' }, select: { id: true, name: true }, orderBy: { name: 'asc' } });

export async function addLecturer(cycleId: number, input: z.infer<typeof lecturerSchema>) {
  const c = await loadCycle(cycleId);
  if (!(await prisma.vendor.findUnique({ where: { id: input.vendorId }, select: { id: true } }))) throw notFound('הספק');
  if (c.lecturers.some((l) => l.vendorId === input.vendorId)) throw new AppError(409, 'DUPLICATE', 'המרצה כבר מוגדר במחזור');
  await prisma.scholarshipLecturer.create({ data: { cycleId, ...input } });
  return cycleDetail(cycleId);
}

export async function updateLecturer(lecturerId: number, input: z.infer<typeof lecturerUpdateSchema>) {
  const l = await prisma.scholarshipLecturer.findUnique({ where: { id: lecturerId } });
  if (!l) throw notFound('המרצה');
  await prisma.$transaction([
    prisma.scholarshipLecturer.update({ where: { id: lecturerId }, data: input }),
    // תעריף חדש משפיע רק קדימה: מפגשים עתידיים שעוד לא סומנו
    prisma.scholarshipSession.updateMany({ where: { cycleId: l.cycleId, vendorId: l.vendorId, held: null, date: { gt: todayDateOnly() } }, data: { price: input.pricePerSession } }),
  ]);
  return cycleDetail(l.cycleId);
}

const rateOf = (c: Cycle, vendorId: number | null | undefined) => {
  if (!vendorId) return null;
  const l = c.lecturers.find((x) => x.vendorId === vendorId);
  if (!l) throw new AppError(400, 'VALIDATION', 'המרצה לא מוגדר במחזור. יש להוסיף אותו בלשונית המרצים');
  return l.pricePerSession;
};

export async function addSessions(cycleId: number, input: z.infer<typeof sessionsSchema>) {
  const c = await loadCycle(cycleId);
  const data = input.sessions.map((s) => ({ ...s, cycleId, price: rateOf(c, s.vendorId) }));
  await prisma.$transaction(data.map((d) => prisma.scholarshipSession.create({ data: d })));
  return cycleDetail(cycleId);
}

async function loadSession(sessionId: number) {
  const s = await prisma.scholarshipSession.findUnique({ where: { id: sessionId } });
  if (!s) throw notFound('המפגש');
  return s;
}

export async function updateSession(sessionId: number, input: z.infer<typeof sessionUpdateSchema>) {
  const s = await loadSession(sessionId);
  const changedLecturer = input.vendorId !== undefined && input.vendorId !== s.vendorId;
  await prisma.scholarshipSession.update({ where: { id: sessionId }, data: { ...input, ...(changedLecturer ? { price: rateOf(await loadCycle(s.cycleId), input.vendorId) } : {}) } });
  return cycleDetail(s.cycleId);
}

export async function deleteSession(sessionId: number) {
  const s = await loadSession(sessionId);
  if (s.held !== null || s.paid) throw new AppError(409, 'HAS_DATA', 'אי אפשר למחוק מפגש שסומנה בו נוכחות או ששולם');
  await prisma.scholarshipSession.delete({ where: { id: sessionId } });
  return cycleDetail(s.cycleId);
}

async function assertParticipants(cycleId: number, ids: number[]) {
  const found = await prisma.scholarshipParticipant.count({ where: { cycleId, id: { in: ids } } });
  if (found !== new Set(ids).size) throw new AppError(400, 'VALIDATION', 'אחד המסומנים אינו משתתף במחזור זה');
}

export async function markAttendance(sessionId: number, input: z.infer<typeof attendanceSchema>) {
  const s = await loadSession(sessionId);
  const ids = input.held ? [...new Set(input.presentParticipantIds)] : [];
  await assertParticipants(s.cycleId, ids);
  await prisma.$transaction([
    prisma.scholarshipAttendance.deleteMany({ where: { sessionId } }),
    ...ids.map((participantId) => prisma.scholarshipAttendance.create({ data: { sessionId, participantId } })),
    prisma.scholarshipSession.update({ where: { id: sessionId }, data: { held: input.held } }),
  ]);
  return cycleDetail(s.cycleId);
}

/* ---------- מועמדים ומשתתפים ---------- */

const notify = (memberId: number, templateKey: 'scholarship.received' | 'scholarship.accepted' | 'scholarship.rejected', cycle: { id: number; name: string; year: number }, vars: Record<string, string> = {}) =>
  sendToMember({ memberId, templateKey, vars: { מחזור: `מחזור "${cycle.name}" ${cycle.year}`, ...vars }, related: { type: 'SCHOLARSHIP', id: cycle.id } });

// ---------- שאלות טופס המועמדות ----------

export const questionSchema = z.object({
  text: z.string().trim().min(1, 'נוסח השאלה הוא שדה חובה').max(300),
  type: z.enum(['TEXT', 'SINGLE_CHOICE', 'MULTI_CHOICE']),
  required: z.boolean().default(false),
  options: z.array(z.object({ label: z.string().trim().min(1, 'אפשרות לא יכולה להיות ריקה').max(120) })).default([]),
}).superRefine((v, ctx) => {
  if (v.type !== 'TEXT' && v.options.length < 2) ctx.addIssue({ code: 'custom', path: ['options'], message: 'שאלת בחירה דורשת לפחות שתי אפשרויות' });
});
export const reorderSchema = z.object({ ids: z.array(id).max(100) });
export const applyAnswersSchema = z.array(z.object({ questionId: id, textValue: z.string().max(2000).nullish(), optionId: id.nullish(), optionIds: z.array(id).nullish() })).default([]);

const questionDto = (q: { id: number; text: string; type: string; required: boolean; options: { id: number; label: string }[] }) =>
  ({ id: q.id, text: q.text, type: q.type, required: q.required, options: q.options.map((o) => ({ id: o.id, label: o.label })) });
const questionInclude = { options: { orderBy: { sortOrder: 'asc' as const } } };

export async function listQuestions(cycleId: number) {
  await loadCycle(cycleId);
  const qs = await prisma.scholarshipQuestion.findMany({ where: { cycleId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude });
  return qs.map(questionDto);
}

export async function addQuestion(cycleId: number, input: z.infer<typeof questionSchema>) {
  await loadCycle(cycleId);
  const max = await prisma.scholarshipQuestion.aggregate({ where: { cycleId }, _max: { sortOrder: true } });
  await prisma.scholarshipQuestion.create({
    data: {
      cycleId, text: input.text, type: input.type, required: input.required, sortOrder: (max._max.sortOrder ?? 0) + 1,
      options: input.type !== 'TEXT' ? { create: input.options.map((o, i) => ({ label: o.label, sortOrder: i })) } : undefined,
    },
  });
  return listQuestions(cycleId);
}

/** התשובות נשמרות כטקסט (נוסח השאלה והתשובה) ולכן עריכה ומחיקה של שאלה לא פוגעות במועמדויות קיימות */
export async function updateQuestion(questionId: number, input: z.infer<typeof questionSchema>) {
  const q = await prisma.scholarshipQuestion.findUnique({ where: { id: questionId } });
  if (!q) throw notFound('השאלה');
  await prisma.$transaction(async (tx) => {
    await tx.scholarshipQuestion.update({ where: { id: questionId }, data: { text: input.text, type: input.type, required: input.required } });
    await tx.scholarshipQuestionOption.deleteMany({ where: { questionId } });
    if (input.type !== 'TEXT') await tx.scholarshipQuestionOption.createMany({ data: input.options.map((o, i) => ({ questionId, label: o.label, sortOrder: i })) });
  });
  return listQuestions(q.cycleId);
}

export async function deleteQuestion(questionId: number) {
  const q = await prisma.scholarshipQuestion.findUnique({ where: { id: questionId } });
  if (!q) throw notFound('השאלה');
  await prisma.scholarshipQuestion.delete({ where: { id: questionId } });
  return listQuestions(q.cycleId);
}

export async function reorderQuestions(cycleId: number, ids: number[]) {
  const existing = await prisma.scholarshipQuestion.findMany({ where: { cycleId }, select: { id: true } });
  if (ids.length !== existing.length || !existing.every((e) => ids.includes(e.id))) throw new AppError(422, 'BAD_ORDER', 'רשימת השאלות לא תואמת');
  await prisma.$transaction(ids.map((qid, i) => prisma.scholarshipQuestion.update({ where: { id: qid }, data: { sortOrder: i + 1 } })));
  return listQuestions(cycleId);
}

/** בודק תשובות מהאתר מול שאלות המחזור, ומחזיר טקסט קריא לכרטיס המועמד */
export async function formatApplicationAnswers(cycleId: number, answers: z.infer<typeof applyAnswersSchema>, extra?: string | null) {
  const qs = await prisma.scholarshipQuestion.findMany({ where: { cycleId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude });
  if (!qs.length) return extra ?? null; // מחזור בלי שאלות מובנות: טקסט חופשי כמו קודם
  const errors: Record<number, string> = {};
  const lines: string[] = [];
  for (const q of qs) {
    const a = answers.find((x) => x.questionId === q.id);
    let shown = '';
    if (q.type === 'TEXT') {
      shown = a?.textValue?.trim() ?? '';
    } else if (q.type === 'SINGLE_CHOICE') {
      const opt = a?.optionId ? q.options.find((o) => o.id === a.optionId) : undefined;
      if (a?.optionId && !opt) errors[q.id] = 'האפשרות שנבחרה אינה תקפה';
      shown = opt?.label ?? '';
    } else {
      const picked = (a?.optionIds ?? []).map((oid) => q.options.find((o) => o.id === oid));
      if (picked.some((o) => !o)) errors[q.id] = 'אחת האפשרויות שנבחרו אינה תקפה';
      shown = picked.filter(Boolean).map((o) => o!.label).join(', ');
    }
    if (!shown && q.required && !errors[q.id]) errors[q.id] = 'שאלת חובה';
    lines.push(`${q.text}\n${shown || '—'}`);
  }
  if (answers.some((a) => !qs.some((q) => q.id === a.questionId))) throw new AppError(422, 'ANSWERS_INVALID', 'התקבלו תשובות לשאלות שאינן שייכות למחזור');
  if (Object.keys(errors).length) throw new AppError(422, 'ANSWERS_INVALID', 'יש להשלים את שאלות הטופס', { errors });
  if (extra) lines.push(`הערות נוספות\n${extra}`);
  return lines.join('\n\n');
}

export async function addCandidate(cycleId: number, input: z.infer<typeof candidateSchema>) {
  const c = await loadCycle(cycleId);
  const m = await prisma.member.findUnique({ where: { id: input.memberId } });
  if (!m) throw notFound('החבר');
  if (m.status.startsWith('REMOVED')) throw new AppError(409, 'MEMBER_REMOVED', 'חבר מורחק לא יכול להגיש מועמדות');
  if (m.status !== 'ACTIVE') throw new AppError(409, 'MEMBER_INACTIVE', 'רק חבר פעיל יכול להגיש מועמדות');
  await assertNotOnProbation(prisma, m.id);
  if (c.candidates.some((x) => x.memberId === m.id)) throw new AppError(409, 'DUPLICATE', 'החבר כבר הגיש מועמדות למחזור זה');
  const created = await prisma.scholarshipCandidate.create({ data: { cycleId, memberId: m.id, answers: input.answers ?? null } });
  await notify(m.id, 'scholarship.received', c);
  return { id: created.id };
}

async function openCandidate(candidateId: number) {
  const x = await prisma.scholarshipCandidate.findUnique({ where: { id: candidateId }, include: { cycle: true } });
  if (!x) throw notFound('המועמדות');
  if (x.status === 'ACCEPTED' || x.status === 'REJECTED') throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה על המועמדות');
  return x;
}

export async function updateCandidate(candidateId: number, input: z.infer<typeof candidateUpdateSchema>) {
  const x = await openCandidate(candidateId);
  await prisma.scholarshipCandidate.update({ where: { id: candidateId }, data: input });
  return cycleDetail(x.cycleId);
}

/** מקסימום שנה וחצי בתכנית: שנה מלאה וחצי, בכל סדר. לא שלושה מחזורים ולא שתי שנים מלאות */
async function assertWithinMaximum(memberId: number, cycleId: number, next: Participation) {
  const others = await prisma.scholarshipParticipant.findMany({ where: { memberId, cycleId: { not: cycleId } } });
  const halves = (p: string) => (p === 'FULL' ? 2 : 1);
  if (others.length >= 2 || others.reduce((n, p) => n + halves(p.participation), 0) + halves(next) > 3) {
    throw new AppError(409, 'MAX_PARTICIPATION', 'אפשר להשתתף בתכנית הסטודנטים שנה וחצי לכל היותר, בשני מחזורים');
  }
}

export async function acceptCandidate(candidateId: number, input: z.infer<typeof acceptSchema>) {
  const x = await openCandidate(candidateId);
  await assertWithinMaximum(x.memberId, x.cycleId, input.participation);
  await prisma.$transaction([
    prisma.scholarshipCandidate.update({ where: { id: candidateId }, data: { status: 'ACCEPTED', decidedAt: new Date(), decidedByName: currentActorName() } }),
    prisma.scholarshipParticipant.create({ data: { cycleId: x.cycleId, memberId: x.memberId, participation: input.participation } }),
  ]);
  await notify(x.memberId, 'scholarship.accepted', x.cycle);
  return cycleDetail(x.cycleId);
}

export async function rejectCandidate(candidateId: number, input: z.infer<typeof rejectSchema>) {
  const x = await openCandidate(candidateId);
  await prisma.scholarshipCandidate.update({ where: { id: candidateId }, data: { status: 'REJECTED', rejectionReason: input.reason, decidedAt: new Date(), decidedByName: currentActorName() } });
  await notify(x.memberId, 'scholarship.rejected', x.cycle, { סיבה: input.reason });
  return cycleDetail(x.cycleId);
}

export async function updateParticipant(participantId: number, input: z.infer<typeof participantUpdateSchema>) {
  const p = await prisma.scholarshipParticipant.findUnique({ where: { id: participantId } });
  if (!p) throw notFound('המשתתף');
  if (input.participation && input.participation !== p.participation) await assertWithinMaximum(p.memberId, p.cycleId, input.participation);
  const leftAt = input.status === 'LEFT' && p.status !== 'LEFT' ? todayDateOnly() : input.status === 'ACTIVE' ? null : undefined;
  await prisma.scholarshipParticipant.update({ where: { id: participantId }, data: { ...input, leftAt } });
  return cycleDetail(p.cycleId);
}

/* ---------- האתר: מחזורים פתוחים ובקשות תזכורת ---------- */

const takesApplications = (c: { registrationOpen: boolean; status: string }) => c.registrationOpen && c.status !== 'FINISHED';

/** מה שמותר להציג לציבור */
export async function publicCycles() {
  const cycles = await prisma.scholarshipCycle.findMany({ where: { OR: [{ sitePublished: true }, { registrationOpen: true }] }, include: { sessions: { select: { date: true } }, questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude } }, orderBy: [{ year: 'asc' }, { id: 'asc' }] });
  const qByCycle = new Map(cycles.map((c) => [c.id, c.questions]));
  return cycles.map((c) => ({
    id: c.id, name: c.name, year: c.year, startDate: c.startDate, weekday: c.weekday,
    // SOON | OPEN | RUNNING | FINISHED. OPEN בדיוק כשהגשת מועמדות מתקבלת
    status: takesApplications(c) ? 'OPEN' : statusOf(c) === 'FINISHED' ? 'FINISHED' : statusOf(c) === 'RUNNING' ? 'RUNNING' : 'SOON',
    registrationOpensAt: c.registrationOpensAt, closedNote: c.closedNote, applyUntil: c.applyUntil, seats: c.seats, applyNote: c.applyNote,
    questions: (qByCycle.get(c.id) ?? []).map(questionDto),
    subtitle: c.subtitle, shortDescription: c.shortDescription, richDescription: c.richDescription, audienceNote: c.audienceNote, uniqueTrait1: c.uniqueTrait1, uniqueTrait2: c.uniqueTrait2,
  }));
}

/** האם המחזור מקבל כרגע מועמדויות. זורק אם לא */
export async function assertTakesApplications(cycleId: number) {
  const c = await prisma.scholarshipCycle.findUnique({ where: { id: cycleId } });
  if (!c || c.hiddenAt) throw notFound('המחזור');
  if (!takesApplications(c)) throw new AppError(409, 'REGISTRATION_CLOSED', 'ההרשמה למחזור זה סגורה');
  return c;
}

const pendingReminders = () => prisma.scholarshipReminderRequest.findMany({
  where: { sentAt: null },
  include: { member: { select: { firstName: true, lastName: true, status: true } } },
  orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
});

/** בקשה אחת ממתינה לכל חבר. בקשה חוזרת לא יוצרת כפילות */
export async function requestReminder(memberId: number) {
  if (!(await prisma.scholarshipReminderRequest.findFirst({ where: { memberId, sentAt: null } }))) {
    await prisma.scholarshipReminderRequest.create({ data: { memberId } });
  }
}

/** שולח לכל מי שממתין, ומוריד את כולם מהרשימה. מי שהורחק בינתיים לא מקבל */
export async function sendReminders(cycleId: number) {
  const c = await assertTakesApplications(cycleId);
  let sent = 0;
  for (const r of await pendingReminders()) {
    // מסמנים לפני השליחה, כדי שלחיצה כפולה לא תשלח פעמיים
    const claimed = await prisma.scholarshipReminderRequest.updateMany({ where: { id: r.id, sentAt: null }, data: { sentAt: new Date(), sentCycleId: cycleId } });
    if (!claimed.count || r.member.status.startsWith('REMOVED')) continue;
    await sendToMember({ memberId: r.memberId, templateKey: 'scholarship.reminder', vars: { מחזור: `מחזור "${c.name}" ${c.year}`, קישור: c.marketingUrl ? `לפרטים ולהרשמה: ${c.marketingUrl} .` : '' }, related: { type: 'SCHOLARSHIP', id: c.id } });
    sent += 1;
  }
  return { sent };
}

/* ---------- משימות ---------- */

export async function addTask(cycleId: number, input: z.infer<typeof taskSchema>) {
  await loadCycle(cycleId);
  await prisma.scholarshipTask.create({ data: { ...input, cycleId, definedDate: todayDateOnly() } });
  return cycleDetail(cycleId);
}

export async function setSubmissions(taskId: number, participantIds: number[]) {
  const t = await prisma.scholarshipTask.findUnique({ where: { id: taskId } });
  if (!t) throw notFound('המשימה');
  const ids = [...new Set(participantIds)];
  await assertParticipants(t.cycleId, ids);
  await prisma.$transaction([
    prisma.scholarshipSubmission.deleteMany({ where: { taskId } }),
    ...ids.map((participantId) => prisma.scholarshipSubmission.create({ data: { taskId, participantId } })),
  ]);
  return cycleDetail(t.cycleId);
}

/* ---------- דוח זכאות וכרטיס חבר ---------- */

/** דוח זכאות למלגות לחודש, להנהלת החשבונות. סכום המפגשים של החודש בלבד, בלי בונוסים */
export async function monthlyReport(month: string) {
  const cycles = await prisma.scholarshipCycle.findMany({ include: full });
  const rows = cycles.flatMap((c) => c.participants.flatMap((p) => {
    const m = eligibilityOf(c, p).months.find((x) => x.month === month);
    return m ? [{ memberId: p.memberId, fullName: fullName(p.member), cycleId: c.id, cycleName: `${c.name} ${c.year}`, held: m.held, attended: m.attended, amount: m.amount, state: m.state }] : [];
  }));
  // אלו לאלו: רק בחודש שבו המחזור הסתיים
  rows.push(...(await mutualMonthlyRows(month)));
  rows.sort((a, b) => a.fullName.localeCompare(b.fullName, 'he'));
  return { month, rows, total: rows.reduce((n, r) => n + (r.amount ?? 0), 0), incomplete: rows.filter((r) => r.state !== 'FINAL').length };
}

export async function memberScholarships(memberId: number) {
  if (!(await prisma.member.findUnique({ where: { id: memberId }, select: { id: true } }))) throw notFound('החבר');
  const cycles = await prisma.scholarshipCycle.findMany({ where: { participants: { some: { memberId } } }, include: full, orderBy: { year: 'desc' } });
  return cycles.map((c) => {
    const p = c.participants.find((x) => x.memberId === memberId)!;
    const e = eligibilityOf(c, p);
    return { cycleId: c.id, cycleName: c.name, year: c.year, participation: p.participation, status: p.status, attended: e.attended, held: e.held, percent: e.percent, total: e.total };
  });
}
