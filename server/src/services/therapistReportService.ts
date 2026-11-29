/**
 * דוח מטפל חודשי בקישור אישי. ב-1 לכל חודש נשלחת בקשה על החודש הקודם: לכל מטפל עצמאי,
 * ואחת לאיש הקשר של סמט עבור כל מטופלי סמט. הדוח שמתקבל ממתין לאישור העו"סית.
 */
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { saveFile } from '../files/fileStore';
import { parseDateOnly, todayDateOnly } from '../lib/dates';
import { deliver } from '../messaging/messageService';
import { registerTickHook } from '../messaging/scheduler';
import { renderText } from '../messaging/templates';

/** טיפולים שמדווחים עליהם */
const REPORTABLE = ['ACTIVE', 'ACTIVE_EXTENSION', 'PENDING_EXTENSION_SIGNATURE'];
/** פחות מזה בחודש: לבדיקה */
export const LOW_SESSIONS = 3;
const SMAT_KEY = 'treatments.smatContact';
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const monthName = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;
const pad = (n: number) => String(n).padStart(2, '0');

export const previousMonth = (now = new Date()) => {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
};

export const smatContactSchema = z.object({
  name: z.string().trim().max(100).default(''),
  email: z.string().trim().email('כתובת מייל לא תקינה').or(z.literal('')).default(''),
  phone: z.string().trim().max(30).default(''),
});
export type SmatContact = z.infer<typeof smatContactSchema>;

export async function smatContact(): Promise<SmatContact> {
  const row = await prisma.appSetting.findUnique({ where: { key: SMAT_KEY } });
  return row ? (JSON.parse(row.value) as SmatContact) : { name: '', email: '', phone: '' };
}
export async function setSmatContact(input: SmatContact) {
  const value = JSON.stringify(input);
  await prisma.appSetting.upsert({ where: { key: SMAT_KEY }, create: { key: SMAT_KEY, value }, update: { value } });
  return input;
}

const link = (token: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/therapist-report/${token}`;

async function sendRequest(requestId: number, to: { name: string; email: string | null; phone: string | null }, vars: Record<string, string>) {
  const channel = to.email ? 'EMAIL' : 'SMS';
  const address = to.email || to.phone || null;
  const tpl = await prisma.messageTemplate.findUnique({ where: { key: 'therapist.report.request' } });
  if (!tpl?.active) return null;
  const all = { שם: to.name, ...vars };
  const row = await prisma.outboxMessage.create({
    data: {
      channel, toAddress: address, templateKey: tpl.key, subject: tpl.subject ? renderText(tpl.subject, all) : null, body: renderText(tpl.body, all),
      status: address ? 'QUEUED' : 'SKIPPED', error: address ? null : 'אין מייל או טלפון לשליחה', relatedType: 'THERAPIST_REPORT', relatedId: requestId,
    },
  });
  if (address) {
    await deliver(row.id);
    await prisma.therapistReportRequest.update({ where: { id: requestId }, data: { sentTo: address } });
  }
  return address;
}

/** יוצר ושולח את הבקשות לחודש. בטוח להרצה חוזרת: לכל מטפל וחודש נוצרת בקשה אחת */
export async function sendMonthlyRequests(year: number, month: number) {
  const treatments = await prisma.psychologicalTreatment.findMany({ where: { status: { in: REPORTABLE }, currentTherapistId: { not: null } }, include: { currentTherapist: true } });
  const targets = new Map<string, { kind: 'PRIVATE' | 'SMAT'; therapistId: number | null; to: { name: string; email: string | null; phone: string | null } }>();
  const contact = await smatContact();
  for (const t of treatments) {
    if (t.track === 'SMAT') targets.set(`SMAT:${year}-${pad(month)}`, { kind: 'SMAT', therapistId: null, to: { name: contact.name || 'איש הקשר של סמט', email: contact.email || null, phone: contact.phone || null } });
    else targets.set(`PRIVATE:${t.currentTherapistId}:${year}-${pad(month)}`, { kind: 'PRIVATE', therapistId: t.currentTherapistId, to: { name: t.currentTherapist!.fullName, email: t.currentTherapist!.email, phone: t.currentTherapist!.phone } });
  }
  let created = 0;
  let notSent = 0;
  for (const [key, target] of targets) {
    const existing = await prisma.therapistReportRequest.findUnique({ where: { key } });
    if (existing?.sentTo || existing?.submittedAt) continue;
    const request = existing ?? (await prisma.therapistReportRequest.create({ data: { key, kind: target.kind, therapistId: target.therapistId, year, month, token: crypto.randomBytes(24).toString('base64url') } }));
    if (!existing) created += 1;
    const address = await sendRequest(request.id, target.to, { חודש: monthName(year, month), קישור: link(request.token) });
    if (!address) notSent += 1;
  }
  return { created, notSent, total: targets.size };
}

registerTickHook(async (now) => {
  if (now.getDate() !== 1 || now.getHours() < 8) return;
  const { year, month } = previousMonth(now);
  // רק בקשות שעוד לא נוצרו: כתובת חסרה לא תשלח שוב ושוב כל דקה
  if (await prisma.therapistReportRequest.count({ where: { year, month } })) return;
  await sendMonthlyRequests(year, month);
});

export async function listRequests() {
  const [rows, therapists, reports] = await Promise.all([
    prisma.therapistReportRequest.findMany({ orderBy: [{ year: 'desc' }, { month: 'desc' }, { id: 'asc' }], take: 200 }),
    prisma.therapist.findMany({ select: { id: true, fullName: true } }),
    prisma.treatmentMonthlyReport.findMany({ where: { status: { in: ['PENDING', 'DRAFT'] } }, include: { therapist: true, treatment: { include: { member: true } } }, orderBy: [{ year: 'desc' }, { month: 'desc' }, { id: 'asc' }] }),
  ]);
  const name = new Map(therapists.map((t) => [t.id, t.fullName]));
  return {
    previousMonth: previousMonth(),
    smatContact: await smatContact(),
    requests: rows.map((r) => ({
      id: r.id, recipient: r.kind === 'SMAT' ? 'סמט (איש הקשר)' : name.get(r.therapistId!) ?? '', month: monthName(r.year, r.month),
      sentTo: r.sentTo, submittedAt: r.submittedAt?.toISOString() ?? null, link: link(r.token),
    })),
    waitingApproval: reports.map((r) => ({
      reportId: r.id, treatmentId: r.treatmentId, memberName: `${r.treatment.member.firstName} ${r.treatment.member.lastName}`, therapist: r.reportedTherapistName ?? r.therapist.fullName,
      month: monthName(r.year, r.month), sessionsHeld: r.sessionsHeld, paidCancellations: r.paidCancellations, notes: r.notes, paymentRequestFileId: r.paymentRequestFileId,
      lowSessions: r.sessionsHeld < LOW_SESSIONS,
    })),
  };
}

// ---------- הטופס של המטפל ----------

async function loadRequest(token: string) {
  const r = await prisma.therapistReportRequest.findUnique({ where: { token } });
  if (!r) throw notFound('הדוח');
  return r;
}

const treatmentsOf = (r: { kind: string; therapistId: number | null }) =>
  prisma.psychologicalTreatment.findMany({
    where: { status: { in: REPORTABLE }, ...(r.kind === 'SMAT' ? { track: 'SMAT', currentTherapistId: { not: null } } : { track: 'PRIVATE', currentTherapistId: r.therapistId }) },
    include: { member: true, currentTherapist: true },
    orderBy: { id: 'asc' },
  });

export async function publicForm(token: string) {
  const r = await loadRequest(token);
  if (r.submittedAt) return { month: monthName(r.year, r.month), kind: r.kind, submitted: true, patients: [] };
  const treatments = await treatmentsOf(r);
  const existing = await prisma.treatmentMonthlyReport.findMany({ where: { year: r.year, month: r.month, treatmentId: { in: treatments.map((t) => t.id) } } });
  return {
    month: monthName(r.year, r.month),
    kind: r.kind,
    submitted: false,
    // למטפל מוצגים שם המטופל בלבד
    patients: treatments.map((t) => ({
      treatmentId: t.id,
      name: `${t.member.firstName} ${t.member.lastName}`,
      therapistName: r.kind === 'SMAT' ? t.currentTherapist!.fullName : null,
      alreadyReported: existing.some((e) => e.treatmentId === t.id && e.therapistId === t.currentTherapistId),
    })),
  };
}

const open = async (token: string) => {
  const r = await loadRequest(token);
  if (r.submittedAt) throw new AppError(409, 'ALREADY_SUBMITTED', 'הדוח לחודש זה כבר נשלח, תודה');
  return r;
};

export async function publicUpload(token: string, data: unknown, name: string) {
  const r = await open(token);
  if ((await prisma.fileAsset.count({ where: { requestId: r.id } })) >= 60) throw new AppError(429, 'TOO_MANY_FILES', 'הגעת למספר הקבצים המרבי לדוח');
  const file = await saveFile({ data, name, category: 'PAYMENT_REQUEST', requestId: r.id, uploadedBy: 'מטפל (קישור דוח)' });
  return { id: file.id, name: file.name };
}

const count = z.number({ invalid_type_error: 'יש להזין מספר' }).int('מספר שלם').min(0, 'מספר לא תקין').max(100, 'מספר לא תקין');
export const submitSchema = z.object({
  rows: z.array(z.object({
    treatmentId: z.number().int(),
    sessionsHeld: count,
    paidCancellations: count,
    notes: z.string().trim().max(2000).nullish(),
    therapistName: z.string().trim().max(100).nullish(),
    fileId: z.number().int().nullish(),
  })).min(1, 'אין שורות לדיווח').max(200),
});

export async function publicSubmit(token: string, input: z.infer<typeof submitSchema>) {
  const r = await open(token);
  const treatments = await treatmentsOf(r);
  const pending = (await publicForm(token)).patients.filter((p) => !p.alreadyReported);
  const rows = input.rows.map((row) => {
    const t = treatments.find((x) => x.id === row.treatmentId);
    if (!t || !pending.some((p) => p.treatmentId === row.treatmentId)) throw new AppError(422, 'NOT_YOURS', 'אחת השורות אינה שייכת לדוח הזה');
    if (r.kind === 'SMAT' && !row.therapistName) throw new AppError(400, 'VALIDATION', 'בדוח סמט יש למלא את שם המטפל בכל שורה', { fields: { therapistName: 'שדה חובה' } });
    return { row, t };
  });
  if (new Set(rows.map((x) => x.t.id)).size !== rows.length || rows.length !== pending.length) throw new AppError(400, 'VALIDATION', 'יש למלא שורה אחת לכל מטופל', { fields: { rows: 'יש למלא את כל המטופלים' } });
  const fileIds = rows.flatMap((x) => (x.row.fileId ? [x.row.fileId] : []));
  if (fileIds.length && (await prisma.fileAsset.count({ where: { id: { in: fileIds }, requestId: r.id } })) !== new Set(fileIds).size)
    throw new AppError(422, 'BAD_FILE', 'הקובץ המצורף לא נמצא');

  await prisma.$transaction(async (tx) => {
    // עדכון מותנה: שתי שליחות במקביל לא ייצרו דוחות כפולים
    const { count: claimed } = await tx.therapistReportRequest.updateMany({ where: { id: r.id, submittedAt: null }, data: { submittedAt: new Date() } });
    if (!claimed) throw new AppError(409, 'ALREADY_SUBMITTED', 'הדוח לחודש זה כבר נשלח, תודה');
    for (const { row, t } of rows) {
      await tx.treatmentMonthlyReport.create({
        data: {
          treatmentId: t.id, therapistId: t.currentTherapistId!, year: r.year, month: r.month, sessionsHeld: row.sessionsHeld, paidCancellations: row.paidCancellations,
          notes: row.notes || null, ratePerSession: t.sessionCost ?? t.currentTherapist!.pricePerSession, copayPerSession: t.copayPerSession, status: 'PENDING',
          paymentRequestFileId: row.fileId ?? null, reportedTherapistName: r.kind === 'SMAT' ? row.therapistName! : null, requestId: r.id,
        },
      });
      if (row.fileId) await tx.fileAsset.update({ where: { id: row.fileId }, data: { treatmentId: t.id } });
      // לעו"סית: משימה לבדוק את ההתאמה, עם הערת המטפל אם יש
      const note = row.notes ? ` · הערת המטפל: ${row.notes.slice(0, 200)}` : '';
      const low = row.sessionsHeld < LOW_SESSIONS ? ' · פחות מ-3 פגישות בחודש' : '';
      await tx.treatmentTask.create({ data: { treatmentId: t.id, title: `לבדוק ולאשר דוח מטפל ${monthName(r.year, r.month)}${low}${note}`, dueDate: parseDateOnly(todayDateOnly()) } });
    }
  });
  return { ok: true };
}
