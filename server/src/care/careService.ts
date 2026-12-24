import { CareEntry, CareReferral, Member, PersonalPlan } from '@prisma/client';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { addDays, ageFromBirthYear, parseDateOnly, toDateOnly, todayDateOnly } from '../lib/dates';
import {
  ACTIVITY_NEEDS_DETAIL, ACTIVITY_TYPES, ALWAYS_RESPONSE, CLAIM_TYPES, CLOSED_REFERRALS, DURATIONS, ENTRY_KINDS, EXTERNAL_PROVIDERS, EXTERNAL_TYPES, FORMATS, INTERVENTIONS, NATURES, NEED_GROUPS,
  CLAIM_SECTION, INFO_SECTION, INFO_TOPICS, INTERVENTION_SECTION, LEGACY_NEEDS, PLAN_END_REASONS, REFERRAL_STATUS, RESPONSE_GROUPS, RIGHTS_TOPICS, SUPPORT_TOPICS, SW_SECTIONS, TALK_TOPICS,
} from './careMeta';

/**
 * תכנית אישית לחבר וייעוץ קצר (האפיון הסופי).
 * שיוך לביטוח לאומי נקבע רק כאן: התנעת תכנית מסובסדת משייכת, וסיום התכנית מסיר ומפנה מקום במכסה.
 */

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optStr = (max = 3000) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());
const dateStr = z.string({ required_error: 'יש לבחור תאריך' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין');
const optDate = z.preprocess(emptyToNull, dateStr.nullable().optional());
const keys = (r: Record<string, string>) => Object.keys(r) as [string, ...string[]];
const NEEDS = Object.assign({}, LEGACY_NEEDS, ...NEED_GROUPS.map((g) => g.items)) as Record<string, string>;
const RESPONSES = Object.assign({}, ...RESPONSE_GROUPS.map((g) => g.items)) as Record<string, string>;
const isResponse = (code: string) => code in RESPONSES || (code.startsWith('REF:') && code.slice(4) in EXTERNAL_TYPES);
const fieldError = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });

const csv = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);
const json = <T>(v: string | null): T[] => (v ? (JSON.parse(v) as T[]) : []);
const fullName = (m: Member) => `${m.firstName} ${m.lastName}`;

// ======================= תנאי שיוך לביטוח לאומי ומכסה =======================

/** שני התנאים יחד: גיל 18 עד 30, ורווק/ה או גרוש/ה בלי ילדים */
export function eligibility(m: Pick<Member, 'birthYear' | 'maritalStatus' | 'childrenCount'>) {
  const reasons: string[] = [];
  const age = ageFromBirthYear(m.birthYear);
  if (age === null) reasons.push('חסרה שנת לידה בכרטיס החבר');
  else if (age < 18 || age > 30) reasons.push(`גיל ${age} (נדרש 18 עד 30)`);
  if (!m.maritalStatus) reasons.push('חסר מצב משפחתי בכרטיס החבר');
  else if (!['SINGLE', 'DIVORCED', 'DIVORCED_NO_CHILDREN'].includes(m.maritalStatus)) reasons.push('נדרש רווק/ה או גרוש/ה ללא ילדים');
  if (m.childrenCount === null) reasons.push('חסר מספר ילדים בכרטיס החבר');
  else if (m.childrenCount > 0) reasons.push('יש ילדים (נדרש ללא ילדים)');
  return { eligible: reasons.length === 0, reasons };
}

const DEFAULT_QUOTA = 45;
const quotaKey = (year = new Date().getFullYear()) => `btl.quota.${year}`;

export async function quota() {
  const year = new Date().getFullYear();
  const row = await prisma.appSetting.findUnique({ where: { key: quotaKey(year) } });
  const used = await prisma.member.count({ where: { nationalInsurance: true } });
  return { year, limit: row ? Number(row.value) : DEFAULT_QUOTA, used };
}

export async function setQuota(limit: number) {
  await prisma.appSetting.upsert({ where: { key: quotaKey() }, update: { value: String(limit) }, create: { key: quotaKey(), value: String(limit) } });
  return quota();
}

// ======================= תכנית אישית =======================

const detailed = (codes: z.ZodType<string>) => z.array(z.object({ code: codes, detail: z.string().trim().max(500).default('') }));

export const planCreateSchema = z.object({
  memberId: z.number({ required_error: 'יש לבחור חבר' }).int(),
  socialWorker: z.string({ required_error: 'יש לבחור עו"סית' }).trim().min(1, 'יש לבחור עו"סית').max(80),
  requestId: z.number().int().nullish(),
  /** אישור להמשיך למרות אי-עמידה בתנאים: התכנית לא תסובסד ולא תשויך לביטוח לאומי */
  acceptException: z.boolean().default(false),
  yehudaApproval: z.boolean().default(false),
});

export const planUpdateSchema = z.object({
  socialWorker: z.string().trim().min(1).max(80).optional(),
  background: optStr(5000),
  plannedEndDate: optDate,
  needs: detailed(z.string().refine((c) => c in NEEDS, 'צורך לא מוכר')).optional(),
  externalCurrent: z.array(z.object({ type: z.enum(keys(EXTERNAL_TYPES)), provider: z.enum(keys(EXTERNAL_PROVIDERS)), detail: z.string().trim().max(500).default('') })).optional(),
  responses: detailed(z.string().refine(isResponse, 'מענה לא מוכר')).optional(),
});

export const planFinishSchema = z.object({
  endDate: optDate,
  reason: z.enum(keys(PLAN_END_REASONS), { required_error: 'יש לבחור סיבת סיום' }),
  successRating: z.coerce.number({ invalid_type_error: 'יש לדרג מ-1 עד 5' }).int().min(1, 'יש לדרג מ-1 עד 5').max(5, 'יש לדרג מ-1 עד 5'),
  difficulties: optStr(),
  whatHelped: optStr(),
  followUpNeeded: optStr(),
});

export const quotaSchema = z.object({ limit: z.coerce.number().int().min(0).max(1000) });

async function loadPlan(id: number) {
  const p = await prisma.personalPlan.findUnique({
    where: { id },
    include: { member: true, entries: { orderBy: [{ date: 'desc' }, { id: 'desc' }] }, referrals: { orderBy: [{ referredAt: 'desc' }, { id: 'desc' }] } },
  });
  if (!p) throw notFound('התכנית');
  return p;
}

/** פירוט התערבויות שנפתחת להן רשימה. נשמר כ-JSON בתיעוד */
const detailsSchema = z.object({
  info: z.array(z.enum(keys(INFO_TOPICS))).default([]),
  infoOther: optStr(200),
  claimOther: optStr(200),
  talk: z.array(z.enum(keys(TALK_TOPICS))).default([]),
});
type EntryDetails = { info: string[]; infoOther: string | null; claimOther: string | null; talk: string[] };
const parseDetails = (v: string | null): EntryDetails => {
  const d = v ? (JSON.parse(v) as Partial<EntryDetails>) : {};
  return { info: d.info ?? [], infoOther: d.infoOther ?? null, claimOther: d.claimOther ?? null, talk: d.talk ?? [] };
};

const entryDto = (e: CareEntry) => ({
  id: e.id, kind: e.kind, date: toDateOnly(e.date)!, topics: csv(e.topics), interventions: csv(e.interventions), claimTypes: csv(e.claimTypes), needCodes: csv(e.needCodes), details: parseDetails(e.details),
  partnerName: e.partnerName, format: e.format, duration: e.duration, summary: e.summary, contactName: e.contactName, contactRole: e.contactRole, responseCode: e.responseCode, author: e.author,
});
const referralDto = (r: CareReferral) => ({
  id: r.id, orgName: r.orgName, referredAt: toDateOnly(r.referredAt)!, status: r.status, statusUpdatedAt: r.statusUpdatedAt.toISOString(), open: !CLOSED_REFERRALS.includes(r.status),
});

const planBase = (p: PersonalPlan & { member: Member }) => ({
  id: p.id,
  memberId: p.memberId,
  memberName: fullName(p.member),
  socialWorker: p.socialWorker,
  requestId: p.requestId,
  status: p.status,
  subsidized: p.subsidized,
  exceptionApproved: p.exceptionApproved,
  startedAt: toDateOnly(p.startedAt),
  plannedEndDate: toDateOnly(p.plannedEndDate),
  endedAt: toDateOnly(p.endedAt),
  createdAt: toDateOnly(p.createdAt)!,
});

export async function listPlans(f: { status?: string; socialWorker?: string; memberId?: number }) {
  const rows = await prisma.personalPlan.findMany({
    where: {
      // סל המחזור מוצג רק כשמבקשים אותו
      ...(f.status ? { status: f.status } : { status: { not: 'DISCARDED' } }),
      ...(f.socialWorker ? { socialWorker: f.socialWorker } : {}),
      ...(f.memberId ? { memberId: f.memberId } : {}),
    },
    include: { member: true, entries: true, referrals: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map((p) => ({
    ...planBase(p),
    meetings: p.entries.filter((e) => e.kind === 'MEETING').length,
    openReferrals: p.referrals.filter((r) => !CLOSED_REFERRALS.includes(r.status)).length,
  }));
}

/** ההתערבויות של פגישה אחת, כל אחת עם הכותרת שמתחתיה היא מופיעה במימוש (לפי המסמך של המאפיינת) */
function interventionLines(e: CareEntry): { section: string; text: string }[] {
  const d = parseDetails(e.details);
  const claims = csv(e.claimTypes);
  const out: { section: string; text: string }[] = [];
  for (const code of csv(e.interventions)) {
    const label = INTERVENTIONS[code] ?? code;
    if (code === 'INFO_ACCESS' && d.info.length) {
      for (const t of d.info) out.push({ section: INFO_SECTION[t] ?? 'RIGHTS', text: `${label}: ${t === 'OTHER_TOPIC' && d.infoOther ? `אחר, ${d.infoOther}` : INFO_TOPICS[t]}` });
    } else if (code === 'CLAIM' && claims.length) {
      for (const t of claims) out.push({ section: CLAIM_SECTION[t] ?? 'RIGHTS', text: `${label}: ${t === 'OTHER_CLAIM' && d.claimOther ? `אחר, ${d.claimOther}` : CLAIM_TYPES[t]}` });
    } else if (code === 'THERAPEUTIC_TALK' && d.talk.length) {
      for (const t of d.talk) out.push({ section: 'TALK', text: TALK_TOPICS[t] });
    } else if (INTERVENTION_SECTION[code]) {
      out.push({ section: INTERVENTION_SECTION[code], text: label });
    }
  }
  return out;
}

/** מימוש התכנית בפועל: פעילות מתועדת ששייכת למענה שהוגדר משתבצת מולו אוטומטית */
async function realization(p: Awaited<ReturnType<typeof loadPlan>>) {
  const planned = json<{ code: string; detail: string }>(p.responses);
  const from = p.startedAt;
  const to = p.endedAt ?? new Date();
  const items: Record<string, { date: string; text: string }[]> = Object.fromEntries(planned.map((r) => [r.code, []]));
  // מענה שלא תוכנן אבל קרה בפועל (למשל סדנה שנרשם אליה) מוצג גם הוא במימוש
  const push = (code: string, date: Date, text: string) => { (items[code] ??= []).push({ date: toDateOnly(date)!, text }); };
  const activities: { date: string; type: string; text: string }[] = [];
  const swSections: Record<string, { date: string; text: string }[]> = {};
  const codeOf = (w: { activityType: string; socialType: string | null; kind: string }) =>
    w.activityType === 'SERIES' ? 'SERIES' : w.socialType === 'BUREAUCRACY_HAPPENING' ? 'HAPPENING' : w.kind === 'EVENT' ? 'COMMUNITY_EVENTS' : 'WORKSHOPS';

  if (from) {
    const attended = await prisma.attendance.findMany({
      where: { status: 'PRESENT', registration: { memberId: p.memberId }, session: { date: { gte: parseDateOnly(toDateOnly(from)!), lte: to } } },
      include: { session: { include: { workshop: true } } },
    });
    for (const a of attended) push(codeOf(a.session.workshop), a.session.date, a.session.workshop.name);
    // נרשם לפעילות שעוד לא נרשמה בה נוכחות: מופיע כהרשמה
    const attendedWorkshops = new Set(attended.map((a) => a.session.workshopId));
    const registered = await prisma.registration.findMany({
      where: { memberId: p.memberId, status: 'ACTIVE', workshop: { status: { in: ['PUBLISHED', 'ONGOING', 'FINISHED'] } } },
      include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } },
    });
    for (const r of registered) {
      if (attendedWorkshops.has(r.workshopId)) continue;
      const last = r.workshop.sessions.at(-1);
      if (last && last.date < from) continue; // הסתיימה לפני תחילת התכנית
      push(codeOf(r.workshop), r.workshop.sessions[0]?.date ?? r.registeredAt, `${r.workshop.name} (נרשם)`);
    }
    // קבלה למחזור של תכנית מלגות או אלו לאלו מסומנת מול המענה המתאים בתכנית
    const [scholarships, mutuals] = await Promise.all([
      prisma.scholarshipParticipant.findMany({ where: { memberId: p.memberId, acceptedAt: { lte: to } }, include: { cycle: true } }),
      prisma.mutualParticipant.findMany({ where: { memberId: p.memberId, acceptedAt: { lte: to } }, include: { cycle: true } }),
    ]);
    for (const x of scholarships) push('SCHOLARSHIPS', x.acceptedAt, `${x.cycle.name} ${x.cycle.year} (התקבל/ה למחזור)`);
    for (const x of mutuals) push('ELU_LAELU', x.acceptedAt, `${x.cycle.name} ${x.cycle.year} (התקבל/ה למחזור)`);
    const reports = await prisma.treatmentMonthlyReport.findMany({ where: { treatment: { memberId: p.memberId }, sessionsHeld: { gt: 0 } } });
    for (const r of reports) {
      const month = new Date(Date.UTC(r.year, r.month - 1, 1));
      if (month >= new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)) && month <= to) push('PSYCH_TREATMENT', month, `${r.sessionsHeld} פגישות טיפול בחודש ${r.month}/${r.year}`);
    }
    const mediation = await prisma.mediationContact.findMany({ where: { mediation: { memberId: p.memberId }, kind: { not: 'FUTURE_MEETING' }, date: { gte: from, lte: to } } });
    for (const c of mediation) push('FAMILY_MEDIATION', c.date, c.summary ?? 'מגע בגישור');
  }
  for (const e of p.entries) {
    if (e.kind === 'ACTIVITY' && e.responseCode?.startsWith('ACT:')) activities.push({ date: toDateOnly(e.date)!, type: e.responseCode.slice(4), text: e.summary ?? '' });
    else if (e.kind === 'ACTIVITY' && e.responseCode) push(e.responseCode, e.date, e.summary ?? 'פעילות לא מתועדת');
    else if (e.kind === 'MEETING') {
      // כל ההתערבויות נרשמות מול "תהליך ליווי על ידי עו"ס", מתחת לכותרת משנה לפי הקטגוריה. מול הצרכים אין מימוש
      for (const l of interventionLines(e)) (swSections[l.section] ??= []).push({ date: toDateOnly(e.date)!, text: l.text });
      // קישור לגורם חיצוני בפגישה מתועד מול סוג המענה שנבחר
      // ליד שם הגורם מוצג סטטוס ההפניה הנוכחי (אותה פגישה יוצרת הפניה עם אותו שם ותאריך)
      if (e.responseCode?.startsWith('REF:')) {
        const ref = p.referrals.find((r) => r.orgName === e.partnerName && toDateOnly(r.referredAt) === toDateOnly(e.date));
        push(e.responseCode, e.date, `${e.partnerName ?? 'גורם חיצוני'}${ref ? ` (${REFERRAL_STATUS[ref.status] ?? ref.status})` : ''}`);
      }
    }
  }

  let timeline: { elapsedDays: number; totalDays: number; percent: number } | null = null;
  if (from && p.plannedEndDate) {
    const totalDays = Math.max(1, Math.round((p.plannedEndDate.getTime() - from.getTime()) / 86_400_000));
    const elapsedDays = Math.max(0, Math.round(((p.endedAt ?? new Date()).getTime() - from.getTime()) / 86_400_000));
    timeline = { totalDays, elapsedDays, percent: Math.min(100, Math.round((elapsedDays / totalDays) * 100)) };
  }
  for (const list of Object.values(items)) list.sort((a, b) => b.date.localeCompare(a.date));
  activities.sort((a, b) => b.date.localeCompare(a.date));
  for (const list of Object.values(swSections)) list.sort((a, b) => b.date.localeCompare(a.date));
  return {
    byResponse: items,
    swSections,
    activities,
    meetings: p.entries.filter((e) => e.kind === 'MEETING').length,
    successfulReferrals: p.referrals.filter((r) => r.status === 'STARTED').map(referralDto),
    timeline,
  };
}

export async function getPlan(id: number) {
  const p = await loadPlan(id);
  return {
    ...planBase(p),
    eligibility: eligibility(p.member),
    memberAge: ageFromBirthYear(p.member.birthYear),
    memberMaritalStatus: p.member.maritalStatus,
    background: p.background,
    needs: json<{ code: string; detail: string }>(p.needs),
    externalCurrent: json<{ type: string; provider: string; detail: string }>(p.externalCurrent),
    responses: json<{ code: string; detail: string }>(p.responses),
    endReason: p.endReason,
    successRating: p.successRating,
    difficulties: p.difficulties,
    whatHelped: p.whatHelped,
    followUpNeeded: p.followUpNeeded,
    entries: p.entries.map(entryDto),
    referrals: p.referrals.map(referralDto),
    realization: await realization(p),
  };
}

async function linkRequest(requestId: number | null | undefined, memberId: number, description: string) {
  if (!requestId) return null;
  const r = await prisma.serviceRequest.findUnique({ where: { id: requestId } });
  if (!r) throw notFound('הפנייה');
  if (r.memberId !== memberId) throw new AppError(422, 'CROSS_MEMBER', 'הפנייה שייכת לחבר אחר');
  await prisma.serviceRequestEvent.create({ data: { requestId, type: 'PROCESS_OPENED', description, performedBy: currentActorName() } });
  return requestId;
}

export async function createPlan(input: z.infer<typeof planCreateSchema>) {
  const member = await prisma.member.findUnique({ where: { id: input.memberId } });
  if (!member) throw notFound('החבר');
  const open = await prisma.personalPlan.findFirst({ where: { memberId: member.id, status: { in: ['DRAFT', 'ACTIVE'] } } });
  if (open) throw new AppError(409, 'PLAN_EXISTS', 'לחבר כבר יש תכנית אישית פתוחה', { planId: open.id });
  const check = eligibility(member);
  if (!check.eligible) {
    if (!input.acceptException)
      throw new AppError(422, 'NOT_ELIGIBLE_BTL', 'החבר לא עומד בתנאי השיוך לביטוח לאומי', { reasons: check.reasons });
    if (!input.yehudaApproval) throw fieldError('yehudaApproval', 'תכנית ללא סבסוד מחייבת אישור של יהודה');
  }
  const requestId = await linkRequest(input.requestId, member.id, 'נפתחה תכנית אישית');
  const p = await prisma.personalPlan.create({
    data: {
      memberId: member.id,
      requestId,
      socialWorker: input.socialWorker,
      subsidized: check.eligible,
      exceptionApproved: !check.eligible,
    },
  });
  return getPlan(p.id);
}

const requireOpen = (p: { status: string }) => {
  if (!['DRAFT', 'ACTIVE'].includes(p.status)) throw new AppError(409, 'PLAN_CLOSED', 'התכנית אינה פתוחה לעדכון');
};

export async function updatePlan(id: number, input: z.infer<typeof planUpdateSchema>) {
  const p = await loadPlan(id);
  requireOpen(p);
  // אחרי ההתנעה בניית התכנית ננעלת. התיעוד, ההפניות והמימוש ממשיכים כרגיל
  if (p.status !== 'DRAFT') throw new AppError(409, 'PLAN_LOCKED', 'אחרי שהתכנית הותנעה אי אפשר לערוך את בנייתה');
  const responses = input.responses;
  await prisma.personalPlan.update({
    where: { id },
    data: {
      ...(input.socialWorker && { socialWorker: input.socialWorker }),
      ...(input.background !== undefined && { background: input.background }),
      ...(input.plannedEndDate !== undefined && { plannedEndDate: input.plannedEndDate ? parseDateOnly(input.plannedEndDate) : null }),
      ...(input.needs && { needs: JSON.stringify(input.needs) }),
      ...(input.externalCurrent && { externalCurrent: JSON.stringify(input.externalCurrent) }),
      ...(responses && { responses: JSON.stringify(responses) }),
    },
  });
  return getPlan(id);
}

/** "התנעת התכנית": הרגע שבו החבר משויך לביטוח לאומי (בתכנית מסובסדת), בכפוף למכסה השנתית */
export async function startPlan(id: number) {
  const p = await loadPlan(id);
  if (p.status !== 'DRAFT') throw new AppError(409, 'INVALID_STATUS', 'אפשר להתניע רק תכנית בטיוטה');
  if (!json(p.needs).length) throw new AppError(422, 'PLAN_INCOMPLETE', 'לפני ההתנעה יש להגדיר לפחות צורך אחד');
  // ליווי עו"ס הוא מענה חובה שהעו"סית מסמנת בעצמה. בלעדיו אי אפשר להתניע
  if (!json<{ code: string }>(p.responses).some((r) => r.code === ALWAYS_RESPONSE))
    throw new AppError(422, 'PLAN_INCOMPLETE', 'לפני ההתנעה יש לסמן ליווי עו"ס (מענה חובה)');
  if (json<{ code: string }>(p.responses).filter((r) => r.code !== ALWAYS_RESPONSE).length === 0)
    throw new AppError(422, 'PLAN_INCOMPLETE', 'לפני ההתנעה יש להגדיר לפחות מענה אחד מלבד ליווי העו"ס');
  // רקע חובה, ופירוט קצר חובה ליד כל צורך וכל מענה שסומנו
  if (!p.background?.trim()) throw new AppError(422, 'PLAN_INCOMPLETE', 'לפני ההתנעה יש למלא את הרקע (חובה)');
  if ([...json<{ detail: string }>(p.needs), ...json<{ detail: string }>(p.responses)].some((x) => !x.detail?.trim()))
    throw new AppError(422, 'PLAN_INCOMPLETE', 'לפני ההתנעה יש למלא פירוט קצר ליד כל צורך וכל מענה שסומנו (חובה)');
  if (p.subsidized && !p.member.nationalInsurance) {
    const q = await quota();
    if (q.used >= q.limit) throw new AppError(409, 'QUOTA_FULL', `מכסת השיוכים לביטוח לאומי לשנת ${q.year} מלאה (${q.used} מתוך ${q.limit})`);
  }
  const today = todayDateOnly();
  await prisma.$transaction(async (tx) => {
    await tx.personalPlan.update({ where: { id }, data: { status: 'ACTIVE', startedAt: parseDateOnly(today), plannedEndDate: p.plannedEndDate ?? parseDateOnly(addDays(today, 365)) } });
    if (p.subsidized) await tx.member.update({ where: { id: p.memberId }, data: { nationalInsurance: true } });
  });
  return getPlan(id);
}

export async function finishPlan(id: number, input: z.infer<typeof planFinishSchema>) {
  const p = await loadPlan(id);
  if (p.status !== 'ACTIVE') throw new AppError(409, 'INVALID_STATUS', 'אפשר לסיים רק תכנית פעילה');
  await prisma.$transaction(async (tx) => {
    await tx.personalPlan.update({
      where: { id },
      data: {
        status: 'FINISHED', endedAt: parseDateOnly(input.endDate ?? todayDateOnly()), endReason: input.reason, successRating: input.successRating,
        difficulties: input.difficulties ?? null, whatHelped: input.whatHelped ?? null, followUpNeeded: input.followUpNeeded ?? null,
      },
    });
    // החבר מאבד את השיוך ומתפנה מקום במכסה
    if (p.subsidized) await tx.member.update({ where: { id: p.memberId }, data: { nationalInsurance: false } });
  });
  return getPlan(id);
}

/** סל מחזור: תכנית שנגדעה בטיוטה, בלי שהותנעה. אפשר לשחזר */
export async function setDiscarded(id: number, discarded: boolean) {
  const p = await loadPlan(id);
  if (p.status !== (discarded ? 'DRAFT' : 'DISCARDED')) throw new AppError(409, 'INVALID_STATUS', discarded ? 'אפשר להעביר לסל המחזור רק טיוטה' : 'התכנית אינה בסל המחזור');
  if (!discarded) {
    const open = await prisma.personalPlan.count({ where: { memberId: p.memberId, status: { in: ['DRAFT', 'ACTIVE'] } } });
    if (open) throw new AppError(409, 'PLAN_EXISTS', 'לחבר כבר יש תכנית אישית פתוחה');
  }
  await prisma.personalPlan.update({ where: { id }, data: { status: discarded ? 'DISCARDED' : 'DRAFT' } });
  return getPlan(id);
}

// ======================= תיעוד והפניות (משותף לתכנית ולייעוץ) =======================

export const entrySchema = z.object({
  kind: z.enum(keys(ENTRY_KINDS)),
  date: dateStr,
  topics: z.array(z.string().refine((c) => c in SUPPORT_TOPICS || c in RIGHTS_TOPICS, 'נושא לא מוכר')).default([]),
  interventions: z.array(z.enum(keys(INTERVENTIONS))).default([]),
  claimTypes: z.array(z.enum(keys(CLAIM_TYPES))).default([]),
  needCodes: z.array(z.string()).default([]),
  details: detailsSchema.default({}),
  partnerName: optStr(200),
  format: z.preprocess(emptyToNull, z.enum(keys(FORMATS)).nullable().optional()),
  duration: z.preprocess(emptyToNull, z.enum(keys(DURATIONS)).nullable().optional()),
  summary: optStr(5000),
  contactName: optStr(120),
  contactRole: optStr(120),
  responseCode: optStr(60),
  /** עדכון הסטטוס של הפניות פתוחות, שהמערכת שואלת עליהן בכל פגישה */
  referralUpdates: z.array(z.object({ id: z.number().int(), status: z.enum(keys(REFERRAL_STATUS)) })).default([]),
});
type EntryInput = z.infer<typeof entrySchema>;

function validateEntry(e: EntryInput, target: 'plan' | 'consultation', planStatus?: string) {
  if (e.kind === 'ACTIVITY') {
    if (target !== 'plan') throw fieldError('kind', 'תיעוד פעילות שייך לתכנית אישית בלבד');
    const type = e.responseCode?.startsWith('ACT:') ? e.responseCode.slice(4) : '';
    if (!(type in ACTIVITY_TYPES)) throw fieldError('responseCode', 'יש לבחור את סוג הפעילות');
    if (type === 'THURSDAY' && new Date(`${e.date}T00:00:00Z`).getUTCDay() !== 4) throw fieldError('date', 'חמישי בחצר מתקיים ביום חמישי. יש לתקן את התאריך');
    if (ACTIVITY_NEEDS_DETAIL.includes(type) && !e.summary) throw fieldError('summary', 'יש להזין פירוט קצר');
  }
  if (e.kind === 'EXTERNAL' && !e.contactName) throw fieldError('contactName', 'יש להזין את שם הגורם');
  if (!e.summary && e.kind !== 'ACTIVITY') throw fieldError('summary', e.kind === 'MEETING' && target === 'plan' ? 'סיכום פגישה הוא שדה חובה' : 'יש להזין פרטים');
  if (e.kind === 'MEETING' && target === 'plan') {
    if (e.interventions.includes('INFO_ACCESS')) {
      if (!e.details.info.length) throw fieldError('info', 'יש לבחור איזה זכויות ושירותים');
      if (e.details.info.includes('OTHER_TOPIC') && !e.details.infoOther) throw fieldError('infoOther', 'יש לפרט');
    }
    if (e.interventions.includes('CLAIM') && !e.claimTypes.length) throw fieldError('claimTypes', 'יש לבחור את סוג התביעה');
    if (e.interventions.includes('CLAIM') && e.claimTypes.includes('OTHER_CLAIM') && !e.details.claimOther) throw fieldError('claimOther', 'יש לפרט');
    if (e.interventions.includes('THERAPEUTIC_TALK') && !e.details.talk.length) throw fieldError('talk', 'יש לבחור את נושא השיח');
    if (e.interventions.includes('EXTERNAL_PARTNER') && !e.partnerName) throw fieldError('partnerName', 'יש להזין את שם הגורם');
    if (e.interventions.includes('EXTERNAL_PARTNER') && !(e.responseCode?.startsWith('REF:') && e.responseCode.slice(4) in EXTERNAL_TYPES)) throw fieldError('responseCode', 'יש לבחור את סוג המענה');
  }
}

async function saveEntry(owner: { planId?: number; consultationId?: number }, e: EntryInput) {
  const meeting = e.kind === 'MEETING' && !!owner.planId;
  await prisma.$transaction(async (tx) => {
    await tx.careEntry.create({
      data: {
        ...owner,
        kind: e.kind,
        date: parseDateOnly(e.date),
        topics: e.topics.join(',') || null,
        interventions: e.interventions.join(',') || null,
        claimTypes: e.interventions.includes('CLAIM') ? e.claimTypes.join(',') || null : null,
        needCodes: e.needCodes.join(',') || null,
        details: meeting ? JSON.stringify({
          info: e.interventions.includes('INFO_ACCESS') ? e.details.info : [],
          infoOther: e.interventions.includes('INFO_ACCESS') && e.details.info.includes('OTHER_TOPIC') ? e.details.infoOther ?? null : null,
          claimOther: e.interventions.includes('CLAIM') && e.claimTypes.includes('OTHER_CLAIM') ? e.details.claimOther ?? null : null,
          talk: e.interventions.includes('THERAPEUTIC_TALK') ? e.details.talk : [],
        }) : null,
        partnerName: e.interventions.includes('EXTERNAL_PARTNER') ? e.partnerName ?? null : null,
        format: meeting ? e.format ?? 'FRONTAL' : null,
        duration: meeting ? e.duration ?? 'HOUR' : null,
        summary: e.summary ?? null,
        contactName: e.kind === 'EXTERNAL' ? e.contactName ?? null : null,
        contactRole: e.kind === 'EXTERNAL' ? e.contactRole ?? null : null,
        responseCode: e.kind === 'ACTIVITY' || (meeting && e.interventions.includes('EXTERNAL_PARTNER')) ? e.responseCode ?? null : null,
        author: currentActorName(),
      },
    });
    // עדכוני סטטוס להפניות קיימות של אותו כרטיס בלבד
    for (const u of e.referralUpdates) {
      const found = await tx.careReferral.findFirst({ where: { id: u.id, ...owner } });
      if (found && found.status !== u.status) await tx.careReferral.update({ where: { id: u.id }, data: { status: u.status, statusUpdatedAt: new Date() } });
    }
    // התערבות "קישור לגורם שת"פ חיצוני" יוצרת הפניה למעקב
    if (e.interventions.includes('EXTERNAL_PARTNER') && e.partnerName) {
      const same = await tx.careReferral.findFirst({ where: { ...owner, orgName: e.partnerName, status: { notIn: CLOSED_REFERRALS } } });
      if (!same) await tx.careReferral.create({ data: { ...owner, orgName: e.partnerName, referredAt: parseDateOnly(e.date) } });
    }
  });
}

export async function addPlanEntry(planId: number, input: EntryInput) {
  const p = await loadPlan(planId);
  requireOpen(p);
  // לפני התנעה אין התערבויות בפגישה. נושאי הפגישה וצרכים שעלו בוטלו, ולכן לא נשמרים
  const entry = input.kind === 'MEETING'
    ? { ...input, topics: [], needCodes: [], ...(p.status === 'DRAFT' ? { interventions: [], claimTypes: [], partnerName: null, details: detailsSchema.parse({}) } : {}) }
    : input;
  validateEntry(entry, 'plan', p.status);
  await saveEntry({ planId }, entry);
  return getPlan(planId);
}

export const referralSchema = z.object({ orgName: z.string({ required_error: 'יש להזין את שם הגורם' }).trim().min(1, 'יש להזין את שם הגורם').max(200), referredAt: optDate });
export const referralStatusSchema = z.object({ status: z.enum(keys(REFERRAL_STATUS)) });

export async function updateReferral(id: number, status: string) {
  const r = await prisma.careReferral.findUnique({ where: { id } });
  if (!r) throw notFound('ההפניה');
  await prisma.careReferral.update({ where: { id }, data: { status, statusUpdatedAt: new Date() } });
  return r.planId ? getPlan(r.planId) : getConsultation(r.consultationId!);
}

// ======================= ייעוץ קצר =======================

export const consultationCreateSchema = z.object({
  memberId: z.number({ required_error: 'יש לבחור חבר' }).int(),
  socialWorker: z.string({ required_error: 'יש לבחור עו"סית' }).trim().min(1, 'יש לבחור עו"סית').max(80),
  natures: z.array(z.enum(keys(NATURES))).min(1, 'יש לבחור לפחות מהות אחת'),
  requestId: z.number().int().nullish(),
  startDate: optDate,
});
export const consultationFinishSchema = z.object({ endDate: optDate, notes: optStr() });

/** ייעוץ מיועד למי שאינו משויך לביטוח לאומי ואין לו תכנית אישית פעילה */
async function consultationBlock(memberId: number) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  if (m.nationalInsurance) return 'החבר משויך לביטוח לאומי, ולכן אי אפשר לפתוח לו ייעוץ קצר';
  const active = await prisma.personalPlan.count({ where: { memberId, status: 'ACTIVE' } });
  return active ? 'לחבר יש תכנית אישית פעילה, ולכן אי אפשר לפתוח לו ייעוץ קצר' : null;
}

async function loadConsultation(id: number) {
  const c = await prisma.consultation.findUnique({
    where: { id },
    include: { member: true, entries: { orderBy: [{ date: 'desc' }, { id: 'desc' }] }, referrals: { orderBy: [{ referredAt: 'desc' }, { id: 'desc' }] } },
  });
  if (!c) throw notFound('הייעוץ');
  return c;
}

const consultationDto = (c: Awaited<ReturnType<typeof loadConsultation>>) => ({
  id: c.id, memberId: c.memberId, memberName: fullName(c.member), socialWorker: c.socialWorker, requestId: c.requestId, natures: csv(c.natures), status: c.status,
  startDate: toDateOnly(c.startDate)!, endDate: toDateOnly(c.endDate), endNotes: c.endNotes, meetings: c.entries.filter((e) => e.kind === 'MEETING').length,
  entries: c.entries.map(entryDto), referrals: c.referrals.map(referralDto),
});

export const getConsultation = async (id: number) => consultationDto(await loadConsultation(id));

export async function listConsultations(f: { status?: string; socialWorker?: string; memberId?: number }) {
  const rows = await prisma.consultation.findMany({
    where: { ...(f.status ? { status: f.status } : {}), ...(f.socialWorker ? { socialWorker: f.socialWorker } : {}), ...(f.memberId ? { memberId: f.memberId } : {}) },
    include: { member: true, entries: true, referrals: true },
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
  });
  return rows.map(consultationDto);
}

export async function createConsultation(input: z.infer<typeof consultationCreateSchema>) {
  const blocked = await consultationBlock(input.memberId);
  if (blocked) throw new AppError(409, 'CONSULTATION_BLOCKED', blocked);
  const open = await prisma.consultation.findFirst({ where: { memberId: input.memberId, status: 'ACTIVE' } });
  if (open) throw new AppError(409, 'CONSULTATION_EXISTS', 'לחבר כבר יש ייעוץ פעיל', { consultationId: open.id });
  const requestId = await linkRequest(input.requestId, input.memberId, 'נפתח ייעוץ קצר');
  const c = await prisma.consultation.create({
    data: { memberId: input.memberId, requestId, socialWorker: input.socialWorker, natures: input.natures.join(','), startDate: parseDateOnly(input.startDate ?? todayDateOnly()) },
  });
  return getConsultation(c.id);
}

const requireActive = (c: { status: string }) => {
  if (c.status !== 'ACTIVE') throw new AppError(409, 'CONSULTATION_CLOSED', 'הייעוץ הסתיים');
};

export async function addConsultationEntry(id: number, input: EntryInput) {
  requireActive(await loadConsultation(id));
  validateEntry(input, 'consultation');
  await saveEntry({ consultationId: id }, input);
  return getConsultation(id);
}

export async function addConsultationReferral(id: number, input: z.infer<typeof referralSchema>) {
  requireActive(await loadConsultation(id));
  await prisma.careReferral.create({ data: { consultationId: id, orgName: input.orgName, referredAt: parseDateOnly(input.referredAt ?? todayDateOnly()) } });
  return getConsultation(id);
}

export async function finishConsultation(id: number, input: z.infer<typeof consultationFinishSchema>) {
  requireActive(await loadConsultation(id));
  await prisma.consultation.update({ where: { id }, data: { status: 'FINISHED', endDate: parseDateOnly(input.endDate ?? todayDateOnly()), endNotes: input.notes ?? null } });
  return getConsultation(id);
}

/** לכרטיס החבר ולמסכי הפתיחה */
export async function memberCare(memberId: number) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  return {
    plans: await listPlans({ memberId }),
    consultations: await listConsultations({ memberId }),
    eligibility: eligibility(m),
    consultationBlocked: await consultationBlock(memberId),
  };
}
