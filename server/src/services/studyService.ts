/**
 * צא ולמד: מועדון חברים סגור, סדרות שמוצעות לחברי המועדון בלבד (עם אישור ידני), והצבעות על תכני סדרות עתידיות.
 * הנקודות ב-studyPointsService. מחוץ לתחום כאן: המלגה האוטומטית של הסדרה (מחכה לקובץ החישוב).
 */
import { seriesImagePath } from './seriesImages';
import { assertNotOnProbation, openProbation } from './probationService';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { addDays, parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { balances, earned, grantLaunchBonus, loadKey, localDay, memberPoints, valueOn } from './studyPointsService';
import { courseTotal, maxGrant, studyGrant } from './studyGrant';
import { expensesWhere } from './expenseService';
import { formatAnswers, questionDto, questionInclude } from './studySeriesQuestions';

export const MIN_SERIES_PER_YEAR = 2;
/** אחרי הודעת "לא עמדת בתנאי" יש שבוע לדבר עם מנהל, ואז החבר מוסר אוטומטית */
export const REMOVAL_GRACE_DAYS = 7;
export const STALE_CANDIDATE_DAYS = 3;
/** לפי האפיון יש שתי עונות: חורף וקיץ-אלול. ELUL נשאר רק לסדרות ישנות ומוצג כ"קיץ-אלול" */
const SEASONS = { SUMMER: 'קיץ-אלול', WINTER: 'חורף', ELUL: 'קיץ-אלול' } as const;
export const seasonLabel = (s: string) => SEASONS[s as keyof typeof SEASONS] ?? s;

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').refine((s) => !Number.isNaN(parseDateOnly(s).getTime()) && toDateOnly(parseDateOnly(s)) === s, 'תאריך לא תקין');
const timeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'שעה לא תקינה').nullish();
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
const fullName = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;
const now = () => new Date();

const notify = (memberId: number, templateKey: Parameters<typeof sendToMember>[0]['templateKey'], vars: Record<string, string> = {}, relatedId?: number) =>
  sendToMember({ memberId, templateKey, vars, related: relatedId ? { type: 'STUDY', id: relatedId } : undefined });

/* ============================== המועדון ============================== */

export const clubApplySchema = z.object({ memberId: z.number().int().positive(), answers: text(4000) });
export const decideSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reasonId: z.number().int().positive().nullish(),
});
export const reasonSchema = z.object({ label: z.string().trim().min(1, 'יש לכתוב את הסיבה').max(120), messageText: text(500), isDefault: z.boolean().optional(), active: z.boolean().optional() });

async function reasons() {
  const list = await prisma.studyRejectReason.findMany({ orderBy: { id: 'asc' } });
  if (list.length) return list;
  // סיבה גנרית של חוסר התאמה, ברירת מחדל
  await prisma.studyRejectReason.create({ data: { label: 'חוסר התאמה', messageText: 'לצערנו לא מצאנו התאמה למועדון בשלב זה.', isDefault: true } });
  return prisma.studyRejectReason.findMany({ orderBy: { id: 'asc' } });
}

/** כמה סדרות אושרו לחבר בשנה (סדרה שהתחילה או הסתיימה באותה שנה) */
export async function seriesInYear(year: number) {
  const regs = await prisma.studySeriesRegistration.findMany({ where: { status: 'APPROVED', series: { year } }, select: { memberId: true } });
  const by = new Map<number, number>();
  for (const r of regs) by.set(r.memberId, (by.get(r.memberId) ?? 0) + 1);
  return by;
}

export async function clubOverview(year = new Date().getFullYear()) {
  const [members, candidates, rs, counts] = await Promise.all([
    prisma.studyClubMember.findMany({ include: { member: true }, orderBy: { id: 'asc' } }),
    prisma.studyClubCandidate.findMany({ include: { member: true }, orderBy: { id: 'desc' } }),
    reasons(),
    seriesInYear(year),
  ]);
  const cutoff = now().getTime() - STALE_CANDIDATE_DAYS * 86_400_000;
  const points = await balances(members.map((m) => m.memberId));
  return {
    year,
    minSeries: MIN_SERIES_PER_YEAR,
    reasons: rs,
    members: members.map((m) => ({
      id: m.id, memberId: m.memberId, name: fullName(m.member), phone: m.member.phone, status: m.status, joinedAt: m.joinedAt, leftAt: m.leftAt,
      seriesThisYear: counts.get(m.memberId) ?? 0,
      points: points.get(m.memberId) ?? 0,
      belowMinimum: m.status === 'ACTIVE' && (counts.get(m.memberId) ?? 0) < MIN_SERIES_PER_YEAR,
      removal: m.status === 'ACTIVE' && m.removalNoticeAt && m.removalNoticeYear === now().getFullYear() && m.keepYear !== now().getFullYear()
        ? { noticeDate: localDay(m.removalNoticeAt), removalDate: addDays(localDay(m.removalNoticeAt), REMOVAL_GRACE_DAYS) } : null,
      keptThisYear: m.keepYear === now().getFullYear(),
    })),
    candidates: candidates.map((c) => ({
      id: c.id, memberId: c.memberId, name: fullName(c.member), phone: c.member.phone, answers: c.answers, status: c.status,
      submittedAt: c.submittedAt.toISOString(), decidedAt: c.decidedAt?.toISOString() ?? null, decidedByName: c.decidedByName, rejectionReason: c.rejectionReason,
      stale: c.status === 'PENDING' && c.submittedAt.getTime() < cutoff,
    })),
  };
}

export async function applyToClub(input: z.infer<typeof clubApplySchema>) {
  const member = await prisma.member.findUnique({ where: { id: input.memberId } });
  if (!member) throw notFound('החבר');
  if (member.status.startsWith('REMOVED')) throw new AppError(409, 'MEMBER_REMOVED', 'חבר מורחק לא יכול להגיש מועמדות');
  await assertNotOnProbation(prisma, member.id);
  const existing = await prisma.studyClubMember.findUnique({ where: { memberId: input.memberId } });
  if (existing?.status === 'ACTIVE') throw new AppError(409, 'ALREADY_MEMBER', 'את/ה כבר חבר/ה במועדון.');
  if (await prisma.studyClubCandidate.findFirst({ where: { memberId: input.memberId, status: 'PENDING' } })) throw new AppError(409, 'DUPLICATE', 'כבר הגשת מועמדות, ואנחנו בודקים אותה.');
  const c = await prisma.studyClubCandidate.create({ data: { memberId: input.memberId, answers: input.answers ?? null } });
  await notify(input.memberId, 'study.club.received', {}, c.id);
  return c;
}

export async function decideCandidate(id: number, input: z.infer<typeof decideSchema>) {
  const c = await prisma.studyClubCandidate.findUnique({ where: { id } });
  if (!c) throw notFound('המועמדות');
  if (c.status !== 'PENDING') throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה במועמדות הזאת');
  const who = currentActorName() ?? null;
  if (input.decision === 'APPROVE') {
    await prisma.$transaction(async (tx) => {
      const done = await tx.studyClubCandidate.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', decidedAt: now(), decidedByName: who } });
      if (!done.count) throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה במועמדות הזאת');
      const today = todayDateOnly();
      await tx.studyClubMember.upsert({ where: { memberId: c.memberId }, create: { memberId: c.memberId, joinedAt: today }, update: { status: 'ACTIVE', leftAt: null, joinedAt: today } });
    });
    await notify(c.memberId, 'study.club.approved', {}, id);
    await grantLaunchBonus(c.memberId, c.submittedAt);
  } else {
    const list = await reasons();
    const reason = (input.reasonId ? list.find((r) => r.id === input.reasonId) : list.find((r) => r.isDefault)) ?? list[0];
    if (input.reasonId && !reason) throw new AppError(400, 'VALIDATION', 'סיבת הדחייה לא נמצאה', { fields: { reasonId: 'יש לבחור סיבה' } });
    const done = await prisma.studyClubCandidate.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', decidedAt: now(), decidedByName: who, rejectReasonId: reason.id, rejectionReason: reason.label } });
    if (!done.count) throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה במועמדות הזאת');
    await notify(c.memberId, 'study.club.rejected', { נימוק: reason.messageText ?? '' }, id);
  }
  return clubOverview();
}

export async function setMemberStatus(id: number, active: boolean) {
  const m = await prisma.studyClubMember.findUnique({ where: { id } });
  if (!m) throw notFound('חבר המועדון');
  // החזרה ידנית היא החלטת מנהל להמשיך: בדיקת סוף השנה לא תסיר אותו שוב השנה
  await prisma.studyClubMember.update({ where: { id }, data: active ? { status: 'ACTIVE', leftAt: null, keepYear: now().getFullYear(), removalNoticeAt: null, removalNoticeYear: null } : { status: 'INACTIVE', leftAt: todayDateOnly() } });
  return clubOverview();
}

export async function addReason(input: z.infer<typeof reasonSchema>) {
  await reasons();
  await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.studyRejectReason.updateMany({ data: { isDefault: false } });
    await tx.studyRejectReason.create({ data: { label: input.label, messageText: input.messageText ?? null, isDefault: !!input.isDefault } });
  });
  return clubOverview();
}

export async function updateReason(id: number, input: z.infer<typeof reasonSchema>) {
  if (!(await prisma.studyRejectReason.findUnique({ where: { id } }))) throw notFound('הסיבה');
  await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.studyRejectReason.updateMany({ data: { isDefault: false } });
    await tx.studyRejectReason.update({ where: { id }, data: { label: input.label, messageText: input.messageText ?? null, ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}), ...(input.active !== undefined ? { active: input.active } : {}) } });
  });
  return clubOverview();
}

/* ============================== סדרות ============================== */

const seriesFields = {
  name: z.string().trim().min(1, 'יש להזין שם לסדרה').max(150),
  year: z.number({ required_error: 'יש להזין שנה' }).int().min(2000).max(2100),
  season: z.enum(['SUMMER', 'WINTER', 'ELUL'], { errorMap: () => ({ message: 'יש לבחור עונה' }) }),
  weekday: z.number().int().min(0).max(6).nullish(),
  sessionsCount: z.number().int().min(1).max(60).nullish(),
  vendorId: z.number().int().positive().nullish(),
  startDate: dateField.nullish(),
  pageUrl: text(500),
  minAge: z.number().int().min(0).max(120).nullish(),
  maxAge: z.number().int().min(0).max(120).nullish(),
  startTime: timeField,
  endTime: timeField,
  description: text(3000),
  participationGrant: z.number().min(0).max(100_000).nullish(),
  registrationOpen: z.boolean().optional(),
  excludeSeriesId: z.number().int().positive().nullish(),
  lecturerFee: z.number().min(0).max(100_000).nullish(),
};
const timesOrder = (v: { startTime?: string | null; endTime?: string | null }, ctx: z.RefinementCtx) => {
  if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'שעת הסיום חייבת להיות אחרי שעת ההתחלה' });
};
export const seriesCreateSchema = z.object(seriesFields).superRefine(timesOrder);
export const seriesUpdateSchema = z.object(seriesFields).partial().extend({ status: z.enum(['DRAFT', 'OPEN', 'FINISHED']).optional() }).superRefine(timesOrder);
export const sessionSchema = z.object({ date: dateField, startTime: timeField, endTime: timeField, lecturerFee: z.number().min(0).max(100_000).nullish() });
const regIds = z.array(z.number().int().positive());
// onTime ו-backOnTime לא חובה: כשלא נשלחו, הסימון הקיים נשמר
export const attendanceSchema = z.object({ held: z.boolean(), presentRegistrationIds: regIds, onTimeIds: regIds.optional(), backOnTimeIds: regIds.optional() });
export const bonusSchema = z.object({
  points: z.number().int().min(0).max(1000).nullable(),
});
export const registerSchema = z.object({ memberId: z.number().int().positive() });
export const registrationDecisionSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: text(300) });

type SeriesRow = Awaited<ReturnType<typeof loadSeries>>;

async function loadSeries(id: number) {
  const s = await prisma.studySeries.findUnique({
    where: { id },
    include: {
      sessions: { orderBy: [{ date: 'asc' }, { id: 'asc' }], include: { attendance: true } },
      registrations: { include: { member: true, attendance: true }, orderBy: { id: 'asc' } },
    },
  });
  if (!s) throw notFound('הסדרה');
  return s;
}

/** "מתקיים כרגע" נגזר מתאריך המפגש הראשון, כמו בתכנית המלגות */
function statusOf(s: { status: string; sessions: { date: string }[]; startDate: string | null }) {
  if (s.status === 'OPEN') {
    const first = s.sessions[0]?.date ?? s.startDate;
    if (first && first <= todayDateOnly()) return 'RUNNING';
  }
  return s.status;
}

const vendorName = async (id: number | null) => (id ? (await prisma.vendor.findUnique({ where: { id }, select: { name: true } }))?.name ?? null : null);

async function seriesDto(s: SeriesRow) {
  const status = statusOf(s);
  const held = s.sessions.filter((x) => x.held).length;
  const participants = s.registrations.filter((r) => r.status === 'APPROVED');
  // מלגה: מתמלאת לבד לפי טבלת החישוב. לכל משתתף היא מחושבת רק בסיום הסדרה, כשיודעים כמה מפגשים התקיימו
  const total = courseTotal({ status, sessionsCount: s.sessionsCount, sessions: s.sessions });
  const pts = await earned(s.registrations.map((r) => r.memberId));
  return {
    id: s.id, name: s.name, year: s.year, season: s.season, seasonLabel: seasonLabel(s.season), weekday: s.weekday, sessionsCount: s.sessionsCount,
    vendorId: s.vendorId, lecturerName: await vendorName(s.vendorId), startDate: s.startDate, endDate: s.endDate, pageUrl: s.pageUrl,
    minAge: s.minAge, maxAge: s.maxAge, status,
    imageFileId: s.imageFileId, cardImageFileId: s.cardImageFileId, originalImages: { card: !!s.cardImageOriginalFileId, main: !!s.imageOriginalFileId },
    published: s.status !== 'DRAFT', registrationFlag: s.registrationOpen, registrationOpen: status === 'OPEN' && s.registrationOpen,
    excludeSeriesId: s.excludeSeriesId, excludeSeriesName: s.excludeSeriesId ? (await prisma.studySeries.findUnique({ where: { id: s.excludeSeriesId }, select: { name: true, year: true } }).then((x) => (x ? `${x.name} ${x.year}` : null))) : null, lecturerFee: s.lecturerFee,
    startTime: s.startTime, endTime: s.endTime, description: s.description, participationGrant: maxGrant(total),
    registrantsPending: s.registrations.filter((r) => r.status === 'PENDING').length,
    participantsCount: participants.length,
    sessionsHeld: held,
    pointsClosedAt: s.pointsClosedAt?.toISOString() ?? null,
    sessions: s.sessions.map((x) => ({ id: x.id, n: s.sessions.indexOf(x) + 1, date: x.date, startTime: x.startTime, endTime: x.endTime, held: x.held, lecturerFee: x.lecturerFee, presentIds: x.attendance.map((a) => a.registrationId), onTimeIds: x.attendance.filter((a) => a.onTime).map((a) => a.registrationId), backOnTimeIds: x.attendance.filter((a) => a.backOnTime).map((a) => a.registrationId) })),
    registrations: s.registrations.map((r) => ({
      answers: r.answers, id: r.id, memberId: r.memberId, name: fullName(r.member), phone: r.member.phone, status: r.status, createdAt: r.createdAt.toISOString(),
      decidedByName: r.decidedByName, rejectionReason: r.rejectionReason, attended: r.attendance.length, bonusPoints: r.bonusPoints,
      scholarship: status === 'FINISHED' && r.status === 'APPROVED' ? studyGrant(total, r.attendance.length) : null,
      points: (pts.get(r.memberId) ?? []).filter((i) => i.seriesId === s.id).reduce((n, i) => n + i.points, 0),
    })),
  };
}

/** משובים ששויכו לסדרה (בלשונית "שאלונים ומשובים") */
export async function seriesFeedback(id: number) {
  await loadSeries(id);
  const forms = await prisma.form.findMany({ where: { programType: 'STUDY_SERIES', programId: id }, orderBy: { id: 'asc' } });
  return forms.map((f) => ({ id: f.id, name: f.name, kind: f.kind }));
}

/** הוצאות שנרשמו באזור הכספים ושויכו לסדרה */
export async function seriesFinance(id: number) {
  const s = await loadSeries(id);
  const items = (await expensesWhere({ seriesId: id })).filter((i) => i.status !== 'CANCELLED');
  const total = Math.round(items.reduce((n, i) => n + (i.amount ?? 0), 0) * 100) / 100;
  // עלות מפגשי הלימוד מחושבת לפי שכר המרצה שהוגדר למפגש
  const lecturers = Math.round(s.sessions.reduce((n, x) => n + (x.lecturerFee ?? 0), 0) * 100) / 100;
  return { items, expensesTotal: total, lecturersTotal: lecturers, total: Math.round((total + lecturers) * 100) / 100 };
}

export async function listSeries() {
  const rows = await prisma.studySeries.findMany({ include: { sessions: { orderBy: { date: 'asc' }, include: { attendance: true } }, registrations: { include: { member: true, attendance: true } } }, orderBy: [{ year: 'desc' }, { id: 'desc' }] });
  return Promise.all(rows.map(async (s) => {
    const { sessions: _s, registrations: _r, ...rest } = await seriesDto(s);
    return rest;
  }));
}

export async function seriesDetail(id: number) {
  return seriesDto(await loadSeries(id));
}

/** מפגשים שבועיים מהתאריך הראשון שמתאים ליום שנבחר, אם הוגדרו יום, תאריך ומספר מפגשים ועוד אין מפגשים */
async function createWeeklySessions(seriesId: number) {
  const s = await prisma.studySeries.findUniqueOrThrow({ where: { id: seriesId }, include: { sessions: { select: { id: true } } } });
  if (s.sessions.length || s.weekday === null || !s.startDate || !s.sessionsCount) return;
  let d = s.startDate;
  while (parseDateOnly(d).getUTCDay() !== s.weekday) d = addDays(d, 1);
  await prisma.studySeriesSession.createMany({ data: Array.from({ length: s.sessionsCount }, (_, i) => ({ seriesId, date: addDays(d, 7 * i), startTime: s.startTime, endTime: s.endTime, lecturerFee: s.lecturerFee })) });
}

export async function createSeries(input: z.infer<typeof seriesCreateSchema>) {
  const s = await prisma.studySeries.create({ data: { name: input.name, year: input.year, season: input.season, weekday: input.weekday ?? null, sessionsCount: input.sessionsCount ?? null, vendorId: input.vendorId ?? null, startDate: input.startDate ?? null, pageUrl: input.pageUrl ?? null, minAge: input.minAge ?? null, maxAge: input.maxAge ?? null, startTime: input.startTime ?? null, endTime: input.endTime ?? null, description: input.description ?? null, participationGrant: input.participationGrant ?? null } });
  await createWeeklySessions(s.id);
  return seriesDetail(s.id);
}

export async function updateSeries(id: number, input: z.infer<typeof seriesUpdateSchema>) {
  const s = await loadSeries(id);
  const { status, ...rest } = input;
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) data[k] = v;
  if (status === 'OPEN') {
    const pick = <K extends keyof typeof s>(k: K) => ((input as Record<string, unknown>)[k as string] !== undefined ? (input as Record<string, unknown>)[k as string] : s[k]);
    const missing = [!pick('name') && 'שם', pick('weekday') === null && 'יום בשבוע', !pick('startDate') && 'תאריך התחלה', !pick('sessionsCount') && 'מספר מפגשים', !pick('vendorId') && 'מרצה', !pick('startTime') && 'שעת התחלה', !pick('endTime') && 'שעת סיום', !pick('description') && 'תיאור לאתר (תוכן לאתר)'].filter(Boolean);
    if (missing.length) throw new AppError(400, 'VALIDATION', `לפני פרסום באתר יש להשלים: ${missing.join(', ')}`, { fields: { publish: missing.join(', ') } });
    data.status = 'OPEN';
  } else if (status === 'DRAFT') {
    if (s.registrations.some((r) => r.status === 'APPROVED')) throw new AppError(409, 'HAS_PARTICIPANTS', 'יש משתתפים מאושרים, אי אפשר להחזיר לטיוטה');
    data.status = 'DRAFT';
  } else if (status === 'FINISHED') {
    data.status = 'FINISHED';
    data.endDate = s.sessions.at(-1)?.date ?? todayDateOnly();
  }
  await prisma.studySeries.update({ where: { id }, data });
  // שכר המרצה למפגש: מתעדכן במפגשים שעוד לא קיבלו סכום אחר
  if (input.lecturerFee !== undefined && input.lecturerFee !== s.lecturerFee) {
    await prisma.studySeriesSession.updateMany({ where: { seriesId: id, OR: [{ lecturerFee: null }, { lecturerFee: s.lecturerFee }] }, data: { lecturerFee: input.lecturerFee ?? null } });
  }
  // שינוי בלוח הזמנים (תאריך, יום, מספר מפגשים) מייצר את המפגשים מחדש, כל עוד לא סומנה נוכחות ולא הוזנו מפגשים ידנית אחרת
  const scheduleChanged = (['startDate', 'weekday', 'sessionsCount'] as const).some((k) => input[k] !== undefined && input[k] !== s[k]);
  const untouched = s.sessions.every((x) => x.held === null && x.attendance.length === 0);
  if (scheduleChanged && untouched && s.sessions.length) await prisma.studySeriesSession.deleteMany({ where: { seriesId: id } });
  if (status === 'FINISHED') await syncArchiveOptions();
  await createWeeklySessions(id);
  return seriesDetail(id);
}

export async function addSession(seriesId: number, input: z.infer<typeof sessionSchema>) {
  await loadSeries(seriesId);
  const base = await prisma.studySeries.findUniqueOrThrow({ where: { id: seriesId }, select: { lecturerFee: true } });
  await prisma.studySeriesSession.create({ data: { seriesId, date: input.date, startTime: input.startTime ?? null, endTime: input.endTime ?? null, lecturerFee: input.lecturerFee ?? base.lecturerFee } });
  return seriesDetail(seriesId);
}

export async function updateSession(id: number, input: z.infer<typeof sessionSchema>) {
  const s = await prisma.studySeriesSession.findUnique({ where: { id } });
  if (!s) throw notFound('המפגש');
  await prisma.studySeriesSession.update({ where: { id }, data: { date: input.date, startTime: input.startTime ?? null, endTime: input.endTime ?? null, lecturerFee: input.lecturerFee ?? null } });
  return seriesDetail(s.seriesId);
}

export async function deleteSession(id: number) {
  const s = await prisma.studySeriesSession.findUnique({ where: { id } });
  if (!s) throw notFound('המפגש');
  if (s.held !== null) throw new AppError(409, 'HELD', 'אי אפשר למחוק מפגש שנוכחות כבר סומנה בו');
  await prisma.studySeriesSession.delete({ where: { id } });
  return seriesDetail(s.seriesId);
}

export async function markAttendance(sessionId: number, input: z.infer<typeof attendanceSchema>) {
  const s = await prisma.studySeriesSession.findUnique({ where: { id: sessionId }, include: { series: { include: { registrations: true } } } });
  if (!s) throw notFound('המפגש');
  if (s.date > todayDateOnly()) throw new AppError(409, 'FUTURE', 'אי אפשר לסמן נוכחות במפגש שטרם התקיים');
  const ok = new Set(s.series.registrations.filter((r) => r.status === 'APPROVED').map((r) => r.id));
  const ids = [...new Set(input.presentRegistrationIds)].filter((x) => ok.has(x));
  if (ids.length !== new Set(input.presentRegistrationIds).size) throw new AppError(400, 'VALIDATION', 'אפשר לסמן נוכחות רק למשתתפים מאושרים');
  const old = await prisma.studySeriesAttendance.findMany({ where: { sessionId } });
  const flag = (sent: number[] | undefined, key: 'onTime' | 'backOnTime', id: number) => (sent ? sent.includes(id) : !!old.find((a) => a.registrationId === id)?.[key]);
  await prisma.$transaction([
    prisma.studySeriesAttendance.deleteMany({ where: { sessionId } }),
    prisma.studySeriesAttendance.createMany({ data: input.held ? ids.map((registrationId) => ({ sessionId, registrationId, onTime: flag(input.onTimeIds, 'onTime', registrationId), backOnTime: flag(input.backOnTimeIds, 'backOnTime', registrationId) })) : [] }),
    prisma.studySeriesSession.update({ where: { id: sessionId }, data: { held: input.held } }),
  ]);
  return seriesDetail(s.seriesId);
}

/* ---------- נקודות ---------- */

export async function setBonus(registrationId: number, points: number | null) {
  const r = await prisma.studySeriesRegistration.findUnique({ where: { id: registrationId } });
  if (!r) throw notFound('ההרשמה');
  if (r.status !== 'APPROVED') throw new AppError(409, 'NOT_PARTICIPANT', 'בונוס ניתן רק למשתתף בסדרה');
  const k = await loadKey();
  const [lo, hi] = [valueOn(k, 'bonusMin', todayDateOnly()), valueOn(k, 'bonusMax', todayDateOnly())];
  if (points !== null && (points < lo || points > hi)) throw new AppError(400, 'VALIDATION', `הבונוס הוא בין ${lo} ל-${hi} נקודות`, { fields: { points: `הבונוס הוא בין ${lo} ל-${hi} נקודות` } });
  await prisma.studySeriesRegistration.update({ where: { id: registrationId }, data: { bonusPoints: points, bonusDate: points === null ? null : r.bonusDate ?? todayDateOnly() } });
  return seriesDetail(r.seriesId);
}

/** "סיימתי לסמן": אחרי המפגש האחרון. מכאן מחושב בונוס סיום סדרה מלאה */
export async function closePoints(seriesId: number, closed: boolean) {
  const s = await loadSeries(seriesId);
  if (closed && (!s.sessions.length || s.sessions.some((x) => x.held === null))) throw new AppError(409, 'SESSIONS_OPEN', 'יש לסמן קודם את כל המפגשים, כולל מפגש שלא התקיים');
  await prisma.studySeries.update({ where: { id: seriesId }, data: { pointsClosedAt: closed ? now() : null } });
  return seriesDetail(seriesId);
}

export const reminderSchema = z.object({ kind: z.enum(['NONE', 'ONE']) });

/** כפתור "שלח תזכורת": לחברים פעילים שלא השתתפו השנה בשום סדרה, או רק באחת */
export async function sendClubReminder(kind: 'NONE' | 'ONE', year = new Date().getFullYear()) {
  const [members, counts] = await Promise.all([prisma.studyClubMember.findMany({ where: { status: 'ACTIVE' } }), seriesInYear(year)]);
  const targets = members.filter((m) => (counts.get(m.memberId) ?? 0) === (kind === 'NONE' ? 0 : 1));
  for (const m of targets) await notify(m.memberId, kind === 'NONE' ? 'study.reminder.none' : 'study.reminder.one', { שנה: String(year) });
  await prisma.studyClubMail.create({ data: { kind: 'REMINDER', subject: kind === 'NONE' ? 'תזכורת: לא השתתפו בשום סדרה השנה' : 'תזכורת: השתתפו בסדרה אחת השנה', sentCount: targets.length, totalCount: members.length } });
  return { sent: targets.length };
}

/* ---------- הרשמה לסדרה ---------- */

const NOT_CLUB_MEMBER = 'ההרשמה לסדרות פתוחה לחברי המועדון בלבד. אפשר להגיש מועמדות למועדון דרך האתר.';

function ageOf(birthYear: number | null) {
  return birthYear ? new Date().getFullYear() - birthYear : null;
}

const overlaps = (a: { start: string | null; end: string | null }, b: { start: string | null; end: string | null }) =>
  !!a.start && !!b.start && a.start <= (b.end ?? '9999-12-31') && b.start <= (a.end ?? '9999-12-31');

/** כל בדיקות הדחייה האוטומטית. מחזיר את ההודעה לנרשם, או null אם אפשר להמשיך */
/** admin: רישום ידני של הצוות. אפשר גם בסדרה מפורסמת שכבר מתקיימת או שהרישום בה סגור, אך לא בטיוטה ולא בסדרה שהסתיימה */
export async function registrationBlock(seriesId: number, memberId: number, admin = false): Promise<string | null> {
  const s = await loadSeries(seriesId);
  if (admin ? s.status === 'DRAFT' || s.status === 'FINISHED' : statusOf(s) !== 'OPEN' || !s.registrationOpen) return 'ההרשמה לסדרה הזאת לא פתוחה.';
  const club = await prisma.studyClubMember.findUnique({ where: { memberId } });
  if (!club || club.status !== 'ACTIVE') return NOT_CLUB_MEMBER;
  const existing = s.registrations.find((r) => r.memberId === memberId);
  if (await openProbation(prisma, memberId)) return 'לא ניתן להירשם. אנא פנו לצוות החצר.';
  if (existing && existing.status !== 'REJECTED' && existing.status !== 'LEFT') return 'כבר נרשמת לסדרה הזאת.';
  const mine = await prisma.studySeriesRegistration.findMany({ where: { memberId, status: { in: ['PENDING', 'APPROVED'] }, seriesId: { not: seriesId } }, include: { series: { include: { sessions: { orderBy: { date: 'asc' } } } } } });
  const span = (x: { startDate: string | null; endDate: string | null; sessions: { date: string }[] }) => ({ start: x.sessions[0]?.date ?? x.startDate, end: x.endDate ?? x.sessions.at(-1)?.date ?? null });
  if (mine.some((r) => r.series.status !== 'FINISHED' && overlaps(span(r.series), span(s)))) return 'את/ה כבר רשום/ה לסדרה אחרת באותו זמן. אפשר להשתתף בסדרה אחת בכל פעם.';
  if (s.excludeSeriesId && (await prisma.studySeriesRegistration.findFirst({ where: { seriesId: s.excludeSeriesId, memberId, status: 'APPROVED' } }))) return 'הסדרה הזאת מיועדת למי שלא השתתף/ה בסדרה קודמת מסוימת.';
  if (s.minAge !== null || s.maxAge !== null) {
    const m = await prisma.member.findUniqueOrThrow({ where: { id: memberId }, select: { birthYear: true } });
    const age = ageOf(m.birthYear);
    if (age === null || (s.minAge !== null && age < s.minAge) || (s.maxAge !== null && age > s.maxAge)) return 'הסדרה הזאת מיועדת לטווח גילאים אחר.';
  }
  return null;
}

export async function register(seriesId: number, memberId: number, opts: { admin?: boolean; answers?: string | null } = {}) {
  if ((await prisma.studySeries.findUnique({ where: { id: seriesId }, select: { hiddenAt: true } }))?.hiddenAt) throw notFound('הסדרה');
  const block = await registrationBlock(seriesId, memberId, opts.admin);
  if (block) throw new AppError(409, block === NOT_CLUB_MEMBER ? 'NOT_CLUB_MEMBER' : 'REGISTRATION_BLOCKED', block);
  const s = await prisma.studySeries.findUniqueOrThrow({ where: { id: seriesId } });
  const r = await prisma.studySeriesRegistration.upsert({
    where: { seriesId_memberId: { seriesId, memberId } },
    create: { seriesId, memberId, answers: opts.answers ?? null },
    update: { status: 'PENDING', decidedAt: null, decidedByName: null, rejectionReason: null, createdAt: now(), answers: opts.answers ?? null },
  });
  await notify(memberId, 'study.series.pending', { סדרה: s.name }, seriesId);
  return r;
}

export async function decideRegistration(id: number, input: z.infer<typeof registrationDecisionSchema>) {
  const r = await prisma.studySeriesRegistration.findUnique({ where: { id }, include: { series: true } });
  if (!r) throw notFound('ההרשמה');
  if (r.status !== 'PENDING') throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה בהרשמה הזאת');
  const approve = input.decision === 'APPROVE';
  if (approve) {
    // בדיקה חוזרת: בזמן ההמתנה החבר יכול היה להירשם לסדרה אחרת שאושרה
    const clash = await prisma.studySeriesRegistration.findMany({ where: { memberId: r.memberId, status: 'APPROVED', seriesId: { not: r.seriesId } }, include: { series: { include: { sessions: { orderBy: { date: 'asc' } } } } } });
    const mine = await loadSeries(r.seriesId);
    const span = (x: { startDate: string | null; endDate: string | null; sessions: { date: string }[] }) => ({ start: x.sessions[0]?.date ?? x.startDate, end: x.endDate ?? x.sessions.at(-1)?.date ?? null });
    if (clash.some((c) => c.series.status !== 'FINISHED' && overlaps(span(c.series), span(mine)))) throw new AppError(409, 'CLASH', 'החבר כבר משתתף בסדרה אחרת באותו זמן');
  }
  const done = await prisma.studySeriesRegistration.updateMany({ where: { id, status: 'PENDING' }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: now(), decidedByName: currentActorName() ?? null, rejectionReason: approve ? null : input.reason ?? null } });
  if (!done.count) throw new AppError(409, 'DECIDED', 'כבר התקבלה החלטה בהרשמה הזאת');
  await notify(r.memberId, approve ? 'study.series.approved' : 'study.series.rejected', { סדרה: r.series.name }, r.seriesId);
  return seriesDetail(r.seriesId);
}

export async function addRegistration(seriesId: number, input: z.infer<typeof registerSchema>) {
  await register(seriesId, input.memberId, { admin: true });
  return seriesDetail(seriesId);
}

/** סדרות לאתר: פתוחות להרשמה, מתקיימות כעת ונסגרו (הסתיימו). טיוטה לא נשלחת. `status` אומר איזו מהן, ורק OPEN ניתנת להרשמה */
export async function openSeries() {
  const rows = await prisma.studySeries.findMany({ where: { status: { not: 'DRAFT' } }, include: { sessions: { orderBy: { date: 'asc' } }, questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude } }, orderBy: { id: 'asc' } });
  const qBySeries = new Map(rows.map((r) => [r.id, r.questions]));
  return Promise.all(rows.map(async (s) => ({
    id: s.id, status: statusOf(s) as 'OPEN' | 'RUNNING' | 'FINISHED', registrationOpen: statusOf(s) === 'OPEN' && s.registrationOpen, endDate: s.endDate, name: s.name, year: s.year, season: s.season, seasonLabel: seasonLabel(s.season), weekday: s.weekday, startDate: s.sessions[0]?.date ?? s.startDate,
    sessionsCount: s.sessions.length || s.sessionsCount, lecturerName: await vendorName(s.vendorId), pageUrl: s.pageUrl,
    cardImage: seriesImagePath(s.id, 'card', s.cardImageFileId), image: seriesImagePath(s.id, 'main', s.imageFileId),
    startTime: s.startTime, endTime: s.endTime, description: s.description, participationGrant: maxGrant(courseTotal({ status: statusOf(s), sessionsCount: s.sessionsCount, sessions: s.sessions })), minAge: s.minAge, maxAge: s.maxAge,
    questions: (qBySeries.get(s.id) ?? []).map(questionDto),
  })));
}

/** ספקים שאפשר לבחור כמרצה בסדרה (לא מטפלים) */
export async function lecturers() {
  const rows = await prisma.vendor.findMany({ where: { kind: 'REGULAR' }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  return rows;
}

/** כרטיס חבר: מצב המועדון והסדרות שלקח בהן חלק */
export async function memberStudy(memberId: number) {
  const [club, regs] = await Promise.all([
    prisma.studyClubMember.findUnique({ where: { memberId } }),
    prisma.studySeriesRegistration.findMany({ where: { memberId, status: { in: ['PENDING', 'APPROVED'] } }, include: { series: { include: { sessions: true } }, attendance: true }, orderBy: { id: 'desc' } }),
  ]);
  const candidate = await prisma.studyClubCandidate.findFirst({ where: { memberId, status: 'PENDING' } });
  const pts = club ? (await earned([memberId])).get(memberId) ?? [] : [];
  const votes = await prisma.studyVoteUnit.findMany({ where: { memberId }, include: { choices: { include: { item: true } } }, orderBy: { id: 'desc' } });
  return {
    isMember: !!club,
    points: club ? await memberPoints(memberId) : null,
    club: club ? { status: club.status, joinedAt: club.joinedAt, leftAt: club.leftAt } : null,
    pendingCandidacy: !!candidate,
    series: regs.map((r) => ({
      registrationId: r.id, seriesId: r.seriesId, name: r.series.name, year: r.series.year, seasonLabel: seasonLabel(r.series.season),
      status: r.status, attended: r.attendance.length, held: r.series.sessions.filter((x) => x.held).length,
      seriesStatus: r.series.status,
      // מלגה רק בסדרה שהסתיימה ורק למי שאושר; נקודות שצבר בסדרה
      scholarship: r.series.status === 'FINISHED' && r.status === 'APPROVED' ? studyGrant(courseTotal(r.series), r.attendance.length) : null,
      points: pts.filter((i) => i.seriesId === r.seriesId).reduce((n, i) => n + i.points, 0),
    })),
    votes: votes.map((v) => ({ id: v.id, date: v.createdAt.toISOString(), items: v.choices.map((c) => c.item.name), freeText: v.freeText })),
  };
}

/* ============================== הצבעות ============================== */

export const voteItemSchema = z.object({ kind: z.enum(['OPTION', 'TOPIC', 'IDEA']), name: z.string().trim().min(1, 'יש להזין שם').max(150), description: text(2000), raisedBy: text(150) });
export const voteItemUpdateSchema = z.object({ name: z.string().trim().min(1).max(150).optional(), openNow: z.boolean().optional(), description: text(2000), raisedBy: text(150) });
const MANUAL_KINDS = ['TOPIC', 'IDEA'];
export const castVoteSchema = z.object({
  memberId: z.number().int().positive(),
  itemIds: z.array(z.number().int().positive()).max(50),
  freeTitle: text(150),
  freeText: text(2000),
});
const RENAME_LIMIT = 5;

/** אפשרויות ההצבעה הן רשימת הסדרות שהסתיימו (ארכיון הסדרות). כל סדרה שנסגרה מקבלת אפשרות, סגורה להצבעה עד שהצוות פותח אותה */
export async function syncArchiveOptions() {
  const [finished, existing] = await Promise.all([
    prisma.studySeries.findMany({ where: { status: 'FINISHED' }, select: { name: true } }),
    prisma.studyVoteItem.findMany({ where: { kind: 'OPTION' }, select: { name: true } }),
  ]);
  const have = new Set(existing.map((e) => e.name));
  const missing = [...new Set(finished.map((s) => s.name))].filter((n) => !have.has(n));
  if (missing.length) await prisma.studyVoteItem.createMany({ data: missing.map((name) => ({ kind: 'OPTION', name })) });
}

export async function voteOverview(sort: 'votes' | 'open' | 'last' = 'votes') {
  await syncArchiveOptions();
  const items = await prisma.studyVoteItem.findMany({ include: { windows: { orderBy: { id: 'asc' } }, choices: { include: { unit: true } } } });
  const rows = items.map((i) => ({
    id: i.id, kind: i.kind, name: i.name, description: i.description, raisedBy: i.raisedBy, openNow: i.openNow, votes: i.choices.length,
    lastVoteAt: i.choices.reduce<string | null>((m, c) => { const t = c.unit.createdAt.toISOString(); return !m || t > m ? t : m; }, null),
    windows: i.windows.map((w) => ({ openedAt: w.openedAt, closedAt: w.closedAt })),
    canDelete: MANUAL_KINDS.includes(i.kind) && i.choices.length === 0, canRename: MANUAL_KINDS.includes(i.kind) && i.choices.length < RENAME_LIMIT,
  }));
  rows.sort((a, b) => sort === 'open' ? Number(b.openNow) - Number(a.openNow) || b.votes - a.votes : sort === 'last' ? (b.lastVoteAt ?? '').localeCompare(a.lastVoteAt ?? '') : b.votes - a.votes || a.name.localeCompare(b.name));
  const units = await prisma.studyVoteUnit.findMany({ include: { member: true, choices: { include: { item: true } } }, orderBy: { id: 'desc' }, take: 300 });
  return {
    options: rows.filter((r) => r.kind === 'OPTION'),
    topics: rows.filter((r) => r.kind === 'TOPIC'),
    ideas: rows.filter((r) => r.kind === 'IDEA'),
    units: units.map((u) => ({ id: u.id, memberName: fullName(u.member), date: u.createdAt.toISOString(), options: u.choices.filter((c) => c.item.kind === 'OPTION').map((c) => c.item.name), topics: u.choices.filter((c) => c.item.kind === 'TOPIC').map((c) => c.item.name), ideas: u.choices.filter((c) => c.item.kind === 'IDEA').map((c) => c.item.name), freeTitle: u.freeTitle, freeText: u.freeText })),
    freeTexts: units.filter((u) => u.freeText).map((u) => ({ unitId: u.id, date: u.createdAt.toISOString(), title: u.freeTitle, text: u.freeText })),
  };
}

export async function addVoteItem(input: z.infer<typeof voteItemSchema>) {
  if (input.kind === 'OPTION') throw new AppError(400, 'VALIDATION', 'אפשרויות נוצרות לבד מסדרות שהסתיימו. כאן מוסיפים נושאים ורעיונות בלבד', { fields: { kind: 'אפשר להוסיף נושא או רעיון בלבד' } });
  if (await prisma.studyVoteItem.findFirst({ where: { kind: input.kind, name: input.name } })) throw new AppError(409, 'DUPLICATE', 'פריט בשם הזה כבר קיים');
  await prisma.studyVoteItem.create({ data: { kind: input.kind, name: input.name, description: input.kind === 'IDEA' ? input.description ?? null : null, raisedBy: input.kind === 'IDEA' ? input.raisedBy ?? null : null } });
  return voteOverview();
}

export async function updateVoteItem(id: number, input: z.infer<typeof voteItemUpdateSchema>) {
  const item = await prisma.studyVoteItem.findUnique({ where: { id }, include: { _count: { select: { choices: true } } } });
  if (!item) throw notFound('הפריט');
  const data: { name?: string; openNow?: boolean; description?: string | null; raisedBy?: string | null } = {};
  if (item.kind === 'IDEA') {
    if (input.description !== undefined) data.description = input.description;
    if (input.raisedBy !== undefined) data.raisedBy = input.raisedBy;
  }
  if (input.name !== undefined && input.name !== item.name) {
    // אפשרויות לא ניתנות לעריכה חופשית (הן לפי ארכיון הסדרות), ונושא שצבר 5 הצבעות ומעלה נעול
    if (!MANUAL_KINDS.includes(item.kind)) throw new AppError(409, 'LOCKED', 'שם של אפשרות לא נערך כאן');
    if (item._count.choices >= RENAME_LIMIT) throw new AppError(409, 'LOCKED', `נושא שצבר ${RENAME_LIMIT} הצבעות ומעלה לא נערך`);
    data.name = input.name;
  }
  if (input.openNow !== undefined && input.openNow !== item.openNow) {
    data.openNow = input.openNow;
    const today = todayDateOnly();
    if (input.openNow) await prisma.studyVoteWindow.create({ data: { itemId: id, openedAt: today } });
    else await prisma.studyVoteWindow.updateMany({ where: { itemId: id, closedAt: null }, data: { closedAt: today } });
  }
  await prisma.studyVoteItem.update({ where: { id }, data });
  return voteOverview();
}

export async function deleteVoteItem(id: number) {
  const item = await prisma.studyVoteItem.findUnique({ where: { id }, include: { _count: { select: { choices: true } } } });
  if (!item) throw notFound('הפריט');
  if (item.kind === 'OPTION') throw new AppError(409, 'ARCHIVE_OPTION', 'אפשרות נובעת מסדרה שהסתיימה ולכן לא נמחקת. אפשר לסגור אותה להצבעה');
  if (item._count.choices) throw new AppError(409, 'HAS_VOTES', 'הפריט צבר הצבעות ולכן לא נמחק. אפשר לסגור אותו להצבעה');
  await prisma.studyVoteItem.delete({ where: { id } });
  return voteOverview();
}

export async function openVoteItems() {
  await syncArchiveOptions();
  const items = await prisma.studyVoteItem.findMany({ where: { openNow: true }, orderBy: { id: 'asc' } });
  return { options: items.filter((i) => i.kind === 'OPTION').map((i) => ({ id: i.id, name: i.name })), topics: items.filter((i) => i.kind === 'TOPIC').map((i) => ({ id: i.id, name: i.name })), ideas: items.filter((i) => i.kind === 'IDEA').map((i) => ({ id: i.id, name: i.name, description: i.description })) };
}

export async function castVote(input: z.infer<typeof castVoteSchema>) {
  const club = await prisma.studyClubMember.findUnique({ where: { memberId: input.memberId } });
  if (!club || club.status !== 'ACTIVE') throw new AppError(409, 'NOT_CLUB_MEMBER', 'ההצבעה פתוחה לחברי המועדון בלבד.');
  const ids = [...new Set(input.itemIds)];
  if (!ids.length && !input.freeText) throw new AppError(400, 'VALIDATION', 'יש לבחור לפחות אפשרות אחת או לכתוב הצעה');
  const items = await prisma.studyVoteItem.findMany({ where: { id: { in: ids } } });
  if (items.length !== ids.length || items.some((i) => !i.openNow)) throw new AppError(400, 'VALIDATION', 'אחת האפשרויות כבר לא פתוחה להצבעה');
  const unit = await prisma.studyVoteUnit.create({ data: { memberId: input.memberId, freeTitle: input.freeTitle ?? null, freeText: input.freeText ?? null, choices: { create: ids.map((itemId) => ({ itemId })) } } });
  return { ok: true, id: unit.id };
}

/* ============================== תזכורות ============================== */

/** מועמדויות למועדון שממתינות יותר משלושה ימים: מוצגות באדום, ובמסך הראשי כפריט נפרד */
export async function staleCandidatesCount() {
  const cutoff = new Date(now().getTime() - STALE_CANDIDATE_DAYS * 86_400_000);
  return prisma.studyClubCandidate.count({ where: { status: 'PENDING', submittedAt: { lt: cutoff } } });
}
