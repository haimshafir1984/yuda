/**
 * אוטומציות השפ"ח: תשלום למטפל, השתתפות עצמית, משובים, הודעות ותזכורות.
 * כל פעולה תקופתית נשענת על חותמת זמן, כך שהרצה חוזרת לא שולחת פעמיים,
 * ורשומות שנוצרו לפני האוטומציה (בלי חותמת) לא מפעילות הודעות או סנקציות.
 */
import crypto from 'crypto';
import { prisma } from '../db';
import { addDays, parseDateOnly, toDateOnly } from '../lib/dates';
import { sendToContact, sendToMember } from '../messaging/messageService';
import { registerTickHook } from '../messaging/scheduler';
import type { TemplateKey } from '../messaging/templates';
import { nedarimEnabled, payLink, retryUnverified } from './copayPaymentService';
import { monthLabel, pauseTreatment, reportDto, treatmentDto } from './treatmentService';
import { FEEDBACK_KINDS, FeedbackKind, feedbackQuestions } from './treatmentFeedbackService';

export const REMINDER_EVERY_DAYS = 5;
export const OVERDUE_DAYS = 30;
export const FEEDBACK_AFTER: Record<'START' | 'MID', number> = { START: 5, MID: 25 };
export const SESSIONS_LEFT_NOTICE = 10;
export const CHECK_IN_EVERY_DAYS = 60;
const SMAT_REMINDER_DAYS = 7;
const DAY = 86_400_000;
const ACTIVE = ['ACTIVE', 'ACTIVE_EXTENSION'];

const base = () => (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
const dateOnly = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysSince = (from: Date, now: Date) => Math.floor((now.getTime() - from.getTime()) / DAY);

const treatmentInclude = { member: true, currentTherapist: true } as const;
const loadTreatment = (id: number) => prisma.psychologicalTreatment.findUniqueOrThrow({ where: { id }, include: treatmentInclude });
type Loaded = Awaited<ReturnType<typeof loadTreatment>>;

const toMember = (t: Loaded, key: TemplateKey, vars: Record<string, string | number> = {}, appendLine?: string) =>
  sendToMember({ memberId: t.memberId, templateKey: key, vars, related: { type: 'TREATMENT', id: t.id }, appendLine });

/** שורת קישור לתשלום מקוון, רק כשהסליקה מוגדרת */
const payLine = async (reportId: number) => (nedarimEnabled() ? `לתשלום מאובטח: ${await payLink(reportId)}` : undefined);

const toTherapist = async (t: Loaded, key: TemplateKey, vars: Record<string, string | number> = {}) => {
  const th = t.currentTherapist;
  if (!th) return null;
  return sendToContact({ name: th.fullName, email: th.email, phone: th.phone }, key, { מטופל: `${t.member.firstName} ${t.member.lastName}`, ...vars }, { type: 'TREATMENT', id: t.id });
};

const task = (treatmentId: number, title: string, now = new Date()) => prisma.treatmentTask.create({ data: { treatmentId, title, dueDate: parseDateOnly(dateOnly(now)) } });

const exception = (treatmentId: number, kind: string, description: string, now: Date) =>
  prisma.treatmentEvent.create({ data: { treatmentId, type: 'EXCEPTION', description, date: now, exceptionKind: kind, performedBy: 'אוטומציה' } });

/** כשל בהודעה לא מפיל את הפעולה שגרמה לה */
const quietly = async (fn: () => Promise<unknown>) => {
  try { await fn(); } catch { /* הכשל נראה בתיבת היוצאות */ }
};

// ---------- אחרי פעולות ----------

/** אישור דוח: הדרישה עוברת להנהלת חשבונות, המטפל מקבל אישור, והמטופל מקבל דרישת השתתפות עצמית */
export async function afterApproval(reportId: number) {
  const report = await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: reportId }, include: { therapist: true } });
  const r = reportDto(report);
  const now = new Date();
  await prisma.treatmentMonthlyReport.update({
    where: { id: reportId },
    data: { ...(r.therapistTotal > 0 && r.therapistPaymentStatus === 'PENDING' ? { therapistPaymentStatus: 'ACCOUNTING', accountingAt: now } : {}) },
  });
  const t = await loadTreatment(report.treatmentId);
  const month = monthLabel(r.year, r.month);
  if (r.therapistTotal > 0) {
    await quietly(() => sendToContact({ name: report.therapist.fullName, email: report.therapist.email, phone: report.therapist.phone }, 'therapist.payment.received', { חודש: month }, { type: 'TREATMENT', id: t.id }));
  }
  if (r.copayTotal > 0 && r.copayPaymentStatus === 'PENDING') {
    await prisma.treatmentMonthlyReport.update({ where: { id: reportId }, data: { copayDemandSentAt: now } });
    const line = await payLine(reportId).catch(() => undefined);
    await quietly(() => toMember(t, 'treatment.copay.demand', {
      חודש: month, פגישות: r.sessionsHeld, ביטולים: r.paidCancellations, 'מחיר לפגישה': r.copayPerSession, סכום: r.copayTotal,
    }, line));
  }
  await quietly(() => noticeSessionsLeft(report.treatmentId, now));
  await quietly(() => evaluateFeedback(report.treatmentId, now));
  const after = await loadTreatment(report.treatmentId);
  if (after.status === 'FINISHED') await afterFinish(after.id);
}

async function noticeSessionsLeft(treatmentId: number, now: Date) {
  const full = await prisma.psychologicalTreatment.findUniqueOrThrow({ where: { id: treatmentId }, include: { member: true, currentTherapist: true, extensions: true, monthlyReports: { where: { status: 'APPROVED' }, select: { sessionsHeld: true } } } });
  const d = treatmentDto(full);
  if (!ACTIVE.includes(full.status) || d.remainingSessions > SESSIONS_LEFT_NOTICE || d.remainingSessions === 0) return;
  // עדכון מותנה: ההודעה נשלחת פעם אחת
  const { count } = await prisma.psychologicalTreatment.updateMany({ where: { id: treatmentId, tenLeftSentAt: null }, data: { tenLeftSentAt: now } });
  if (!count) return;
  await toMember(full, 'treatment.tenleft.member', { נותרו: d.remainingSessions });
  await toTherapist(full, 'treatment.tenleft.therapist', { נותרו: d.remainingSessions });
}

export async function afterPause(treatmentId: number) {
  const t = await loadTreatment(treatmentId);
  await quietly(() => toMember(t, 'treatment.paused.member'));
  await quietly(() => toTherapist(t, 'treatment.paused.therapist'));
}

export async function afterFinish(treatmentId: number) {
  const t = await loadTreatment(treatmentId);
  if (t.status !== 'FINISHED') return;
  // אם כבר נשלחה הודעת סיום, לא שולחים שוב
  const sent = await prisma.outboxMessage.count({ where: { relatedType: 'TREATMENT', relatedId: treatmentId, templateKey: 'treatment.finished.member' } });
  if (!sent) {
    await quietly(() => toMember(t, 'treatment.finished.member'));
    await quietly(() => toTherapist(t, 'treatment.finished.therapist'));
  }
  await quietly(() => sendFeedback(treatmentId, 'END', new Date()));
}

// ---------- משובים ----------

async function sendFeedback(treatmentId: number, kind: FeedbackKind, now: Date) {
  const questions = await feedbackQuestions(kind);
  if (!questions.length) return false; // בלי שאלות לא שולחים
  if (await prisma.treatmentFeedback.findUnique({ where: { treatmentId_kind: { treatmentId, kind } } })) return false;
  const token = crypto.randomBytes(24).toString('base64url');
  await prisma.treatmentFeedback.create({ data: { treatmentId, kind, token, questions: JSON.stringify(questions), sentAt: now, lastReminderAt: now } });
  const t = await loadTreatment(treatmentId);
  await toMember(t, 'treatment.feedback.request', { סוג: FEEDBACK_KINDS[kind], קישור: `${base()}/treatment-feedback/${token}` });
  return true;
}

/** משוב התחלה אחרי 5 פגישות, ומשוב אמצע אחרי 25 (לפי דיווחים מאושרים) */
export async function evaluateFeedback(treatmentId: number, now: Date) {
  const t = await prisma.psychologicalTreatment.findUniqueOrThrow({ where: { id: treatmentId }, include: { monthlyReports: { where: { status: 'APPROVED' }, select: { sessionsHeld: true, accountingAt: true, copayDemandSentAt: true } } } });
  if (!ACTIVE.includes(t.status)) return;
  const held = t.monthlyReports.reduce((sum, r) => sum + r.sessionsHeld, 0);
  for (const kind of ['START', 'MID'] as const) if (held >= FEEDBACK_AFTER[kind]) await sendFeedback(treatmentId, kind, now);
}

async function feedbackTick(now: Date) {
  const open = await prisma.treatmentFeedback.findMany({ where: { submittedAt: null }, include: { treatment: { include: treatmentInclude } } });
  for (const f of open) {
    if (!f.overdueAt && daysSince(f.sentAt, now) >= OVERDUE_DAYS) {
      await prisma.treatmentFeedback.update({ where: { id: f.id }, data: { overdueAt: now } });
      const label = FEEDBACK_KINDS[f.kind as FeedbackKind];
      await exception(f.treatmentId, 'MANUAL', `איחור במילוי ${label}: עברו ${OVERDUE_DAYS} יום`, now);
      // על משוב סיום אין סנקציה
      if (f.kind !== 'END' && ACTIVE.includes(f.treatment.status)) {
        await pauseTreatment(f.treatmentId, { reason: 'NO_FEEDBACK', note: `${label} לא מולא תוך ${OVERDUE_DAYS} יום (אוטומטי)` });
        await afterPause(f.treatmentId);
        await task(f.treatmentId, `הטיפול הושהה אוטומטית: ${label} לא מולא`, now);
      }
    }
    if (daysSince(f.lastReminderAt ?? f.sentAt, now) >= REMINDER_EVERY_DAYS) {
      await prisma.treatmentFeedback.update({ where: { id: f.id }, data: { lastReminderAt: now } });
      await quietly(() => toMember(f.treatment, 'treatment.feedback.reminder', { סוג: FEEDBACK_KINDS[f.kind as FeedbackKind], קישור: `${base()}/treatment-feedback/${f.token}` }));
    }
  }
}

// ---------- תשלומים ----------

/** שוטף + 30: שלושים יום מסוף החודש שבו הדרישה עברה להנהלת חשבונות */
export const netPlus30 = (d: Date) => addDays(dateOnly(new Date(d.getFullYear(), d.getMonth() + 1, 0)), 30);

async function paymentTick(now: Date) {
  await quietly(() => retryUnverified());
  const today = dateOnly(now);
  const waiting = await prisma.treatmentMonthlyReport.findMany({ where: { therapistPaymentStatus: 'ACCOUNTING', accountingAt: { not: null } } });
  for (const r of waiting) if (today >= netPlus30(r.accountingAt!)) await prisma.treatmentMonthlyReport.update({ where: { id: r.id }, data: { therapistPaymentStatus: 'PAID' } });

  const unpaid = await prisma.treatmentMonthlyReport.findMany({ where: { copayPaymentStatus: 'PENDING', copayDemandSentAt: { not: null } }, include: { therapist: true } });
  for (const report of unpaid) {
    const r = reportDto(report);
    const t = await loadTreatment(report.treatmentId);
    const month = monthLabel(r.year, r.month);
    if (!report.copayOverdueAt && daysSince(report.copayDemandSentAt!, now) >= OVERDUE_DAYS) {
      await prisma.treatmentMonthlyReport.update({ where: { id: report.id }, data: { copayOverdueAt: now } });
      await exception(t.id, 'LATE_PAYMENT', `איחור בתשלום השתתפות עצמית (${month}): ${r.copayTotal} ש"ח`, now);
      await task(t.id, `השתתפות עצמית ל${month} לא שולמה ${OVERDUE_DAYS} יום: לבדוק (השהיה נעשית ידנית)`, now);
    }
    if (daysSince(report.copayLastReminderAt ?? report.copayDemandSentAt!, now) >= REMINDER_EVERY_DAYS) {
      await prisma.treatmentMonthlyReport.update({ where: { id: report.id }, data: { copayLastReminderAt: now } });
      const line = await payLine(report.id).catch(() => undefined);
      await quietly(() => toMember(t, 'treatment.copay.reminder', { חודש: month, סכום: r.copayTotal }, line));
    }
  }
}

// ---------- תזכורות לעו"סית ----------

async function socialWorkerTick(now: Date) {
  // סמט בלי מטפל: תזכורת שבועית, גם אם הכרטיס כבר פעיל
  const smat = await prisma.psychologicalTreatment.findMany({ where: { track: 'SMAT', currentTherapistId: null, status: { not: 'FINISHED' } } });
  for (const t of smat) {
    if (daysSince(t.smatReminderAt ?? t.createdAt, now) < SMAT_REMINDER_DAYS) continue;
    await prisma.psychologicalTreatment.update({ where: { id: t.id }, data: { smatReminderAt: now } });
    await task(t.id, 'סמט: לבדוק מי המטפל שנבחר ולעדכן בכרטיס', now);
  }
  // שיחת חתך: מטפלים עצמאיים בלבד. כרטיס בלי תאריך מקבל תאריך בעוד חודשיים, בלי הצעה מיידית
  await prisma.psychologicalTreatment.updateMany({
    where: { track: 'PRIVATE', status: { in: ACTIVE }, checkInDate: null },
    data: { checkInDate: addDays(dateOnly(now), CHECK_IN_EVERY_DAYS) },
  });
}

export async function automationTick(now: Date) {
  if (now.getHours() < 8) return;
  await paymentTick(now);
  await feedbackTick(now);
  await socialWorkerTick(now);
}
registerTickHook(automationTick);

export type CheckInAnswer = 'WILL_CALL' | 'NOT_NEEDED' | 'SNOOZE';

/** תשובת העו"סית להצעה לשיחת חתך */
export async function answerCheckIn(treatmentId: number, answer: CheckInAnswer, days?: number) {
  const next = addDays(dateOnly(new Date()), answer === 'SNOOZE' ? days! : CHECK_IN_EVERY_DAYS);
  await prisma.psychologicalTreatment.update({ where: { id: treatmentId }, data: { checkInDate: next } });
  if (answer === 'WILL_CALL') await task(treatmentId, 'שיחת חתך עם המטפל: להתקשר ולתעד בדוחות העו"סית');
  return { checkInDate: toDateOnly(parseDateOnly(next)) };
}
