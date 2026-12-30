/**
 * הוצאות (גל 5, שלב ב'): שורות הוצאה, סטטוסים, "לטיפול", כרטסת ספק והוצאות לפעילות.
 * הסטטוס לא נשמר אלא נגזר מהתאריכים ומהחשבונית, כמו בשרשרת שבאפיון. "שולם" הוא סימון ידני.
 * שורה לא נמחקת: ביטול שומר אותה עם סיבה.
 * שורת שכר מטפל מגלה מי בטיפול, ולכן שם החבר והקישור לטיפול מוצגים רק למי שמורשה לראות שפ"ח.
 */
import { Expense, Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentActorName, currentUser } from '../auth/context';
import { LEVEL, MATRIX } from '../auth/permissions';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, readFile, saveFile } from '../files/fileStore';
import { addDays, todayDateOnly, toDateOnly } from '../lib/dates';
import { CATEGORIES, Category, systemSubcategory } from './financeDefaults';
import { linkTherapistToVendor } from './therapistVendors';

export const STATUS_LABEL = {
  FUTURE: 'עתידית', AWAITING_PAYMENT: 'ממתינה לתשלום', INVOICE_PROBLEM: 'בעיית חשבונית', AWAITING_CONFIRM: 'ממתינה לאישור שבוצע תשלום', PAID: 'שולם', CANCELLED: 'בוטלה',
} as const;
export type ExpenseStatus = keyof typeof STATUS_LABEL;

export const METHODS = { TRANSFER: 'העברה בנקאית', CHECK: 'שיק', CASH: 'מזומן', REIMBURSEMENT: 'החזר הוצאות', BARTER: 'ברטר עם ספק', IN_KIND: 'שווה כסף' } as const;
/** בברטר ובשווה כסף לא יוצא כסף, ולכן אין גוף פיננסי */
const NO_BODY: string[] = ['BARTER', 'IN_KIND'];
const methodKeys = Object.keys(METHODS) as [string, ...string[]];

export const money = (n: number) => Math.round(n * 100) / 100;
export const monthOf = (date: string) => date.slice(0, 7);
/** יום מסוים בחודש שאחרי התאריך */
export const dayOfNextMonth = (date: string, day: number) => {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10);
};
export const lastDayOfNextMonth = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
};

export function expenseStatus(
  e: { cancelledAt: Date | null; paidDate: string | null; dueDate: string; payeeType: string; therapistReportId: number | null; method: string | null },
  hasInvoice: boolean,
  today = todayDateOnly(),
): ExpenseStatus {
  if (e.cancelledAt) return 'CANCELLED';
  if (e.paidDate) return 'PAID';
  if (today < `${monthOf(e.dueDate)}-01`) return 'FUTURE';
  // מה-10 לחודש התשלום: תשלום לספק בלי חשבונית. שורת שכר מטפל נוצרת מדרישת תשלום, ולכן לא נבדקת
  const needsInvoice = e.payeeType === 'VENDOR' && e.therapistReportId === null && !NO_BODY.includes(e.method ?? '');
  if (needsInvoice && !hasInvoice && today >= `${monthOf(e.dueDate)}-10`) return 'INVOICE_PROBLEM';
  return today >= e.dueDate ? 'AWAITING_CONFIRM' : 'AWAITING_PAYMENT';
}

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optStr = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());
export const dateStr = z.string({ required_error: 'יש לבחור תאריך' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין');
export const monthStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'חודש לא תקין');
export const optId = z.number().int().positive().nullish();
export const amountNum = z.coerce.number({ invalid_type_error: 'יש להזין סכום' }).positive('הסכום חייב להיות גדול מאפס').max(10_000_000);
const method = z.preprocess(emptyToNull, z.enum(methodKeys).nullable().optional());

export const expenseSchema = z.object({
  subcategoryId: z.number({ required_error: 'יש לבחור תת קטגוריה' }).int().positive(),
  /** ריק מותר: הוצאה שהסכום שלה עוד לא ידוע */
  amount: z.preprocess(emptyToNull, amountNum.nullable().optional()),
  month: monthStr,
  dueDate: dateStr,
  workshopId: optId,
  sessionId: optId,
  /** שיוך לסדרת צא ולמד, במקום פעילות */
  seriesId: optId,
  /** שיוך למחזור בתכנית מלגות, במקום פעילות */
  cycleId: optId,
  cycleSessionId: optId,
  cycleKind: z.preprocess(emptyToNull, z.enum(['COHESION', 'REFRESHMENTS', 'MISC']).nullable().optional()),
  memberId: optId,
  volunteerAreaId: optId,
  payeeType: z.enum(['VENDOR', 'MEMBER', 'STAFF'], { errorMap: () => ({ message: 'יש לבחור מקבל תשלום' }) }),
  vendorId: optId,
  payeeName: optStr(200),
  ordererName: optStr(100),
  description: optStr(1000),
  bodyId: optId,
  method,
  payerName: optStr(100),
  notes: optStr(2000),
});
export type ExpenseInput = z.infer<typeof expenseSchema>;
export const paySchema = z.object({ paidDate: dateStr, bodyId: optId, method, checkNumber: optStr(40) });
export const cancelSchema = z.object({ reason: z.string().trim().min(1, 'יש לכתוב סיבה').max(500) });

export const fieldError = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });

/** בלי משתמש (סידינג ופעולות מערכת) הגישה מלאה */
export const seesTherapy = () => {
  const u = currentUser();
  return !u || MATRIX[u.role].treatments >= LEVEL.VIEW;
};
export const seesFinance = () => {
  const u = currentUser();
  return !u || MATRIX[u.role].finance >= LEVEL.VIEW;
};

type Row = Prisma.ExpenseGetPayload<{ include: { files: true } }>;

/** משלים שמות לשורות: תתי קטגוריות, גופים, פעילויות, חברים וקבצי ההזמנה */
export async function expenseDtos(rows: Row[]) {
  const ids = (pick: (r: Row) => number | null) => [...new Set(rows.map(pick).filter((x): x is number => x !== null))];
  const [subs, bodies, workshops, members, orderFiles, cycles, seriesList] = await Promise.all([
    prisma.expenseSubcategory.findMany(),
    prisma.financialBody.findMany(),
    prisma.workshop.findMany({ where: { id: { in: ids((r) => r.workshopId) } }, select: { id: true, name: true } }),
    prisma.member.findMany({ where: { id: { in: ids((r) => r.memberId) } }, select: { id: true, firstName: true, lastName: true } }),
    prisma.fileAsset.findMany({ where: { orderId: { in: ids((r) => r.orderId) } }, orderBy: { id: 'asc' } }),
    prisma.scholarshipCycle.findMany({ where: { id: { in: ids((r) => r.cycleId) }, hiddenAt: undefined }, select: { id: true, name: true } }),
    prisma.studySeries.findMany({ where: { id: { in: ids((r) => r.seriesId) }, hiddenAt: undefined }, select: { id: true, name: true, year: true } }),
  ]);
  const seriesName = new Map(seriesList.map((x) => [x.id, `${x.name} ${x.year}`]));
  const cycle = new Map(cycles.map((c) => [c.id, c.name]));
  const by = <T extends { id: number }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const sub = by(subs);
  const body = by(bodies);
  const workshop = by(workshops);
  const member = by(members);
  const today = todayDateOnly();
  const therapy = seesTherapy();
  return rows.map((r) => {
    const files = [...r.files, ...orderFiles.filter((f) => r.orderId !== null && f.orderId === r.orderId)];
    const hidden = (r.treatmentId !== null || r.therapistReportId !== null) && !therapy;
    const s = sub.get(r.subcategoryId);
    const m = r.memberId !== null ? member.get(r.memberId) : undefined;
    const status = expenseStatus(r, files.length > 0, today);
    return {
      id: r.id, month: r.month, dueDate: r.dueDate, paidDate: r.paidDate, amount: r.amount,
      status, statusLabel: STATUS_LABEL[status],
      category: (s?.category ?? 'GENERAL') as Category, categoryLabel: CATEGORIES[(s?.category ?? 'GENERAL') as Category],
      subcategoryId: r.subcategoryId, subcategoryName: s?.name ?? '—',
      volunteerAreaId: r.volunteerAreaId, volunteerAreaName: r.volunteerAreaId ? sub.get(r.volunteerAreaId)?.name ?? null : null,
      description: r.description,
      workshopId: r.workshopId, workshopName: r.workshopId ? workshop.get(r.workshopId)?.name ?? null : null, sessionId: r.sessionId,
      seriesId: r.seriesId, seriesName: r.seriesId ? seriesName.get(r.seriesId) ?? null : null,
      cycleId: r.cycleId, cycleName: r.cycleId ? cycle.get(r.cycleId) ?? null : null, cycleSessionId: r.cycleSessionId, cycleKind: r.cycleKind,
      memberId: hidden ? null : r.memberId, memberName: hidden || !m ? null : `${m.firstName} ${m.lastName}`,
      treatmentId: hidden ? null : r.treatmentId,
      fromTherapistReport: r.therapistReportId !== null, fromRecurring: r.recurringId !== null, fromOrderId: r.orderId, needsReview: r.needsReview,
      payeeType: r.payeeType, vendorId: r.vendorId, payeeName: r.payeeName, ordererName: r.ordererName,
      bodyId: r.bodyId, bodyName: r.bodyId ? body.get(r.bodyId)?.name ?? null : null,
      method: r.method, payerName: r.payerName, checkNumber: r.checkNumber, notes: r.notes, cancelReason: r.cancelReason,
      files: files.map(fileDto),
    };
  });
}
export type ExpenseDto = Awaited<ReturnType<typeof expenseDtos>>[number];

const findRows = (where: Prisma.ExpenseWhereInput) => prisma.expense.findMany({ where, include: { files: true }, orderBy: [{ dueDate: 'desc' }, { id: 'desc' }] });
export const expensesWhere = async (where: Prisma.ExpenseWhereInput) => expenseDtos(await findRows(where));

/** סכום השורות שלא בוטלו. שורות בלי סכום לא נספרות */
export const totalOf = (items: { status: string; amount: number | null }[]) => money(items.reduce((sum, i) => sum + (i.status === 'CANCELLED' ? 0 : i.amount ?? 0), 0));

export interface ExpenseQuery { from?: string; to?: string; status?: string; category?: string; subcategoryId?: number; vendorId?: number; bodyId?: number; q?: string; sort?: string }

export async function listExpenses(f: ExpenseQuery) {
  let items = await expensesWhere({
    AND: [
      f.from ? { dueDate: { gte: f.from } } : {},
      f.to ? { dueDate: { lte: f.to } } : {},
      f.subcategoryId ? { subcategoryId: f.subcategoryId } : {},
      f.vendorId ? { vendorId: f.vendorId } : {},
      f.bodyId ? { bodyId: f.bodyId } : {},
    ],
  });
  // בוטלו מוצגות רק כשמבקשים אותן
  items = items.filter((i) => (f.status ? i.status === f.status : i.status !== 'CANCELLED'));
  if (f.category) items = items.filter((i) => i.category === f.category);
  const q = f.q?.trim();
  if (q) items = items.filter((i) => [i.payeeName, i.description, i.workshopName, i.cycleName, i.memberName, i.subcategoryName].some((x) => x?.includes(q)));
  if (f.sort === 'month') items.sort((a, b) => b.month.localeCompare(a.month) || b.dueDate.localeCompare(a.dueDate));
  return { items, total: totalOf(items) };
}

async function loadExpense(id: number) {
  const e = await prisma.expense.findUnique({ where: { id }, include: { files: true } });
  if (!e) throw notFound('שורת ההוצאה');
  return e;
}
export const getExpense = async (id: number) => (await expenseDtos([await loadExpense(id)]))[0];

const requireOpen = (e: Expense) => {
  if (e.cancelledAt) throw new AppError(409, 'CANCELLED', 'השורה בוטלה');
  if (e.paidDate) throw new AppError(409, 'PAID', 'השורה כבר סומנה כשולמה');
};

/** שורת הוצאה של ברטר או שווה כסף מנוהלת מכרטיס ההכנסה, כדי ששני הצדדים יישארו תואמים */
async function requireNotIncome(expenseId: number) {
  if (await prisma.incomeUnit.findFirst({ where: { expenseId } })) throw new AppError(409, 'LINKED_TO_INCOME', 'השורה שייכת לכרטיס הכנסה (ברטר או שווה כסף). מבטלים אותה משם');
}

async function requireBody(bodyId: number | null | undefined, current?: number | null) {
  if (!bodyId) return null;
  const b = await prisma.financialBody.findUnique({ where: { id: bodyId } });
  if (!b || (!b.active && b.id !== current)) throw fieldError('bodyId', 'הגוף הפיננסי לא קיים או לא פעיל');
  return b.id;
}

/** בודק את השיוכים לפי הקטגוריה, ומחזיר את שם מקבל התשלום */
async function resolve(input: ExpenseInput, current?: Expense) {
  const sub = await prisma.expenseSubcategory.findUnique({ where: { id: input.subcategoryId } });
  if (!sub || (!sub.active && sub.id !== current?.subcategoryId)) throw fieldError('subcategoryId', 'תת הקטגוריה לא קיימת או לא פעילה');
  if (sub.category === 'TREATMENT') throw fieldError('subcategoryId', 'הוצאות שפ"ח נוצרות אוטומטית מאישור דוח המטפל');
  // "השיוך צריך להיות ספציפי": הוצאה פר פעילות חייבת פעילות
  if (input.seriesId) {
    // הוצאה של סדרת צא ולמד: משויכת לסדרה ולא לפעילות או למחזור
    if (input.workshopId || input.cycleId) throw fieldError('seriesId', 'הוצאה משויכת לפעילות אחת בלבד');
    if (sub.category !== 'ACTIVITY' && sub.category !== 'GENERAL') throw fieldError('subcategoryId', 'תת הקטגוריה לא מתאימה להוצאה של סדרה');
    if (!(await prisma.studySeries.findUnique({ where: { id: input.seriesId } }))) throw fieldError('seriesId', 'הסדרה לא נמצאה');
  }
  if (input.cycleId) {
    // הוצאה של מחזור: משויכת למחזור ולא לפעילות
    if (input.workshopId) throw fieldError('workshopId', 'הוצאה משויכת או לפעילות או למחזור, לא לשניהם');
    if (sub.category !== 'ACTIVITY' && sub.category !== 'GENERAL') throw fieldError('subcategoryId', 'תת הקטגוריה לא מתאימה להוצאה של מחזור');
    if (!(await prisma.scholarshipCycle.findUnique({ where: { id: input.cycleId } }))) throw fieldError('cycleId', 'המחזור לא נמצא');
    if (!input.cycleKind) throw fieldError('cycleKind', 'יש לבחור סוג הוצאה: יום גיבוש, כיבוד או שונות');
    if (input.cycleKind === 'COHESION') {
      const day = input.cycleSessionId ? await prisma.scholarshipSession.findUnique({ where: { id: input.cycleSessionId } }) : null;
      if (!day || day.cycleId !== input.cycleId || day.kind !== 'BONDING') throw fieldError('cycleSessionId', 'יש לבחור יום גיבוש של המחזור');
    }
  } else if (input.cycleSessionId || input.cycleKind) throw fieldError('cycleId', 'יש לבחור מחזור');
  if (sub.category === 'ACTIVITY' && !input.workshopId && !input.cycleId && !input.seriesId) throw fieldError('workshopId', 'הוצאה פר פעילות חייבת שיוך לפעילות');
  if (sub.category === 'GENERAL' && input.workshopId) throw fieldError('workshopId', 'להוצאה כללית אין שיוך לפעילות');
  if (sub.category === 'ASSISTANCE' && !input.memberId) throw fieldError('memberId', 'הוצאת סיוע חייבת שיוך לחבר');
  if (input.workshopId && !(await prisma.workshop.findUnique({ where: { id: input.workshopId } }))) throw fieldError('workshopId', 'הפעילות לא נמצאה');
  if (input.sessionId) {
    const s = await prisma.workshopSession.findUnique({ where: { id: input.sessionId } });
    if (!s || s.workshopId !== input.workshopId) throw fieldError('sessionId', 'המפגש לא שייך לפעילות');
  }
  const member = input.memberId ? await prisma.member.findUnique({ where: { id: input.memberId } }) : null;
  if (input.memberId && !member) throw fieldError('memberId', 'החבר לא נמצא');
  if (input.volunteerAreaId && !(await prisma.expenseSubcategory.findUnique({ where: { id: input.volunteerAreaId } }))) throw fieldError('volunteerAreaId', 'תחום ההתנדבות לא נמצא');

  let payeeName = input.payeeName ?? '';
  let vendorId: number | null = null;
  if (input.payeeType === 'VENDOR') {
    const v = input.vendorId ? await prisma.vendor.findUnique({ where: { id: input.vendorId } }) : null;
    if (!v) throw fieldError('vendorId', 'יש לבחור ספק');
    payeeName = v.name;
    vendorId = v.id;
  } else if (input.payeeType === 'MEMBER') {
    if (!member) throw fieldError('memberId', 'יש לבחור את החבר שמקבל את התשלום');
    payeeName = `${member.firstName} ${member.lastName}`;
  } else if (!payeeName) throw fieldError('payeeName', 'יש להזין את שם איש הצוות');
  return { payeeName, vendorId };
}

const dataOf = (input: ExpenseInput, who: { payeeName: string; vendorId: number | null }, bodyId: number | null) => ({
  subcategoryId: input.subcategoryId, amount: input.amount == null ? null : money(input.amount), month: input.month, dueDate: input.dueDate,
  workshopId: input.workshopId ?? null, sessionId: input.sessionId ?? null, memberId: input.memberId ?? null,
  seriesId: input.seriesId ?? null, cycleId: input.cycleId ?? null, cycleSessionId: input.cycleId && input.cycleKind === 'COHESION' ? input.cycleSessionId ?? null : null, cycleKind: input.cycleId ? input.cycleKind ?? null : null, volunteerAreaId: input.volunteerAreaId ?? null,
  payeeType: input.payeeType, vendorId: who.vendorId, payeeName: who.payeeName, ordererName: input.ordererName ?? null, description: input.description ?? null,
  bodyId: input.method && NO_BODY.includes(input.method) ? null : bodyId, method: input.method ?? null, payerName: input.payerName ?? null, notes: input.notes ?? null,
});

export async function createExpense(input: ExpenseInput) {
  const who = await resolve(input);
  const e = await prisma.expense.create({ data: { ...dataOf(input, who, await requireBody(input.bodyId)), createdByName: currentActorName() } });
  return getExpense(e.id);
}

/** בשורת שכר מטפל הסכום והשיוכים באים מהדוח. משנים רק את פרטי התשלום */
export const therapistLineSchema = z.object({ dueDate: dateStr, bodyId: optId, method, notes: optStr(2000) });

export async function updateExpense(id: number, body: unknown) {
  const e = await loadExpense(id);
  requireOpen(e);
  if (e.therapistReportId !== null) {
    const input = therapistLineSchema.parse(body);
    await prisma.expense.update({ where: { id }, data: { dueDate: input.dueDate, bodyId: await requireBody(input.bodyId, e.bodyId), method: input.method ?? null, notes: input.notes ?? null } });
  } else {
    const input = expenseSchema.parse(body);
    const who = await resolve(input, e);
    await prisma.expense.update({ where: { id }, data: dataOf(input, who, await requireBody(input.bodyId, e.bodyId)) });
  }
  return getExpense(id);
}

export async function markPaid(id: number, input: z.infer<typeof paySchema>) {
  const e = await loadExpense(id);
  requireOpen(e);
  if (e.amount === null) throw new AppError(409, 'NO_AMOUNT', 'יש להזין סכום לפני שמסמנים כשולם');
  if (input.paidDate > todayDateOnly()) throw fieldError('paidDate', 'תאריך התשלום לא יכול להיות בעתיד');
  const how = input.method ?? e.method;
  if (!how) throw fieldError('method', 'יש לבחור אופן תשלום');
  const bodyId = NO_BODY.includes(how) ? null : await requireBody(input.bodyId ?? e.bodyId, e.bodyId);
  if (!NO_BODY.includes(how) && !bodyId) throw fieldError('bodyId', 'יש לבחור את הגוף הפיננסי שממנו יצא הכסף');
  await prisma.$transaction(async (tx) => {
    // עדכון מותנה: לחיצה כפולה לא תסמן פעמיים
    const done = await tx.expense.updateMany({ where: { id, paidDate: null, cancelledAt: null }, data: { paidDate: input.paidDate, method: how, bodyId, checkNumber: input.checkNumber ?? null, needsReview: false } });
    if (!done.count) throw new AppError(409, 'PAID', 'השורה כבר עודכנה');
    if (e.therapistReportId !== null) await tx.treatmentMonthlyReport.updateMany({ where: { id: e.therapistReportId }, data: { therapistPaymentStatus: 'PAID' } });
  });
  return getExpense(id);
}

/** תיקון טעות בסימון. לא זמין בשכר מטפל, כי הסימון עדכן גם את השפ"ח */
export async function unmarkPaid(id: number) {
  const e = await loadExpense(id);
  await requireNotIncome(id);
  if (!e.paidDate) throw new AppError(409, 'NOT_PAID', 'השורה לא מסומנת כשולמה');
  if (e.therapistReportId !== null) throw new AppError(409, 'THERAPIST_LINE', 'בשורת שכר מטפל אי אפשר לבטל את הסימון');
  await prisma.expense.update({ where: { id }, data: { paidDate: null, checkNumber: null } });
  return getExpense(id);
}

export async function cancelExpense(id: number, reason: string) {
  const e = await loadExpense(id);
  await requireNotIncome(id);
  requireOpen(e);
  if (e.therapistReportId !== null) throw new AppError(409, 'THERAPIST_LINE', 'שורת שכר מטפל מבטלים רק דרך דוח המטפל');
  await prisma.expense.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: reason, needsReview: false } });
  return getExpense(id);
}

export async function markReviewed(id: number) {
  requireOpen(await loadExpense(id));
  await prisma.expense.update({ where: { id }, data: { needsReview: false } });
  return getExpense(id);
}

// ---------- חשבוניות ----------

export async function addInvoice(id: number, data: unknown, name: string) {
  const e = await loadExpense(id);
  if (e.cancelledAt) throw new AppError(409, 'CANCELLED', 'השורה בוטלה');
  await saveFile({ data, name, category: 'EXPENSE_INVOICE', expenseId: id, uploadedBy: currentActorName() });
  return getExpense(id);
}

/** "כספים שקיבל" בכרטסת החבר: מלגות סיוע ששולמו או מתוכננות לו */
export async function memberReceived(memberId: number) {
  const rows = await prisma.expense.findMany({ where: { memberId, payeeType: 'MEMBER', cancelledAt: null }, orderBy: [{ dueDate: 'desc' }, { id: 'desc' }] });
  const subs = await prisma.expenseSubcategory.findMany({ where: { id: { in: rows.map((r) => r.subcategoryId) }, category: 'ASSISTANCE' } });
  return rows.flatMap((r) => {
    const sub = subs.find((x) => x.id === r.subcategoryId);
    return sub ? [{ id: r.id, month: r.month, kind: sub.name, amount: r.amount, paidDate: r.paidDate, dueDate: r.dueDate }] : [];
  });
}

/** רק קבצי הוצאות והזמנות */
export async function readFinanceFile(fileId: number) {
  const f = await prisma.fileAsset.findUnique({ where: { id: fileId }, select: { category: true, expenseId: true, orderId: true } });
  if (!f || f.category !== 'EXPENSE_INVOICE' || (f.expenseId === null && f.orderId === null)) throw notFound('הקובץ');
  return readFile(fileId);
}

// ---------- שכר מטפלים ----------

/** נוצרת כשמאשרים את הדוח החודשי. מועד התשלום: שוטף + 30, כמו בשפ"ח */
export async function createTherapistExpense(reportId: number, tx: Prisma.TransactionClient) {
  const r = await tx.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: reportId }, include: { therapist: true, treatment: true } });
  const amount = money((r.sessionsHeld + r.paidCancellations) * r.ratePerSession);
  if (amount <= 0 || (await tx.expense.findUnique({ where: { therapistReportId: reportId } }))) return;
  const vendorId = await linkTherapistToVendor(r.therapistId, tx);
  const vendor = await tx.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  const sub = await systemSubcategory('THERAPIST_FEE', tx);
  const today = todayDateOnly();
  const endOfMonth = addDays(dayOfNextMonth(today, 1), -1);
  await tx.expense.create({
    data: {
      month: `${r.year}-${String(r.month).padStart(2, '0')}`, dueDate: addDays(endOfMonth, 30), amount, subcategoryId: sub.id,
      description: vendor.kind === 'MULTI_THERAPIST' ? `מטפל: ${r.therapist.fullName}` : null,
      treatmentId: r.treatmentId, memberId: r.treatment.memberId, therapistReportId: r.id,
      payeeType: 'VENDOR', vendorId, payeeName: vendor.name, createdByName: currentActorName(),
    },
  });
}

// ---------- לטיפול ----------

/** שורות הכנסה שהגיע מועדן ועוד לא אושרו */
async function incomeToConfirm() {
  const lines = await prisma.incomeLine.findMany({ where: { cancelledAt: null, receivedDate: null, date: { lte: todayDateOnly() } }, include: { unit: true }, orderBy: { date: 'asc' } });
  return lines.map((l) => ({ id: l.id, unitId: l.unitId, title: l.unit.title, date: l.date, amount: l.amount }));
}

export async function todo() {
  const [open, pendingOrders] = await Promise.all([
    expensesWhere({ cancelledAt: null, paidDate: null }),
    prisma.expenseOrder.count({ where: { status: 'PENDING' } }),
  ]);
  const thisMonth = monthOf(todayDateOnly());
  const invoiceProblems = open.filter((e) => e.status === 'INVOICE_PROBLEM');
  const toConfirm = open.filter((e) => e.status === 'AWAITING_CONFIRM');
  const toReview = open.filter((e) => e.needsReview);
  const missingAmount = open.filter((e) => e.amount === null && monthOf(e.dueDate) <= thisMonth);
  // שורה שמופיעה בכמה רשימות נספרת פעם אחת
  const lines = new Set([...invoiceProblems, ...toConfirm, ...toReview, ...missingAmount].map((e) => e.id));
  const toReceive = await incomeToConfirm();
  return { pendingOrders, invoiceProblems, toConfirm, toReview, missingAmount, incomeToConfirm: toReceive, count: pendingOrders + lines.size + toReceive.length };
}

// ---------- כרטסת ספק, והוצאות לפעילות ----------

export async function vendorLedger(vendorId: number) {
  if (!(await prisma.vendor.findUnique({ where: { id: vendorId } }))) throw notFound('הספק');
  const items = await expensesWhere({ vendorId });
  return { items, total: totalOf(items), unpaid: totalOf(items.filter((i) => i.status !== 'PAID')) };
}

export const facilitatorsSchema = z.object({
  facilitators: z.array(z.object({ vendorId: z.number().int().positive(), sessionRate: z.preprocess(emptyToNull, z.coerce.number().min(0).max(100000).nullable().optional()), paymentMethod: z.preprocess(emptyToNull, z.enum(['PER_SESSION', 'GLOBAL']).nullable().optional()) })).max(10),
});

export async function workshopFinance(workshopId: number) {
  const w = await prisma.workshop.findUnique({ where: { id: workshopId }, include: { sessions: { orderBy: { date: 'asc' } } } });
  if (!w) throw notFound('הפעילות');
  const [items, facilitators] = await Promise.all([expensesWhere({ workshopId }), prisma.workshopFacilitator.findMany({ where: { workshopId }, orderBy: { id: 'asc' } })]);
  const vendors = await prisma.vendor.findMany({ where: { id: { in: facilitators.map((x) => x.vendorId) } } });
  return {
    items, total: totalOf(items),
    sessions: w.sessions.map((s) => ({ id: s.id, date: toDateOnly(s.date)! })),
    facilitators: facilitators.map((x) => ({ vendorId: x.vendorId, vendorName: vendors.find((v) => v.id === x.vendorId)?.name ?? '—', sessionRate: x.sessionRate, paymentMethod: x.paymentMethod })),
  };
}

/** בפעילות רואים את ההוצאות: מנהלי הכספים, ורכז הפעילות הספציפי (ההרשאה לפעילות שלו נאכפת לפני כן) */
export async function activityExpenses(workshopId: number) {
  const u = currentUser();
  if (!seesFinance()) {
    const w = await prisma.workshop.findUnique({ where: { id: workshopId }, select: { coordinatorId: true } });
    if (u?.role !== 'PROGRAM_COORDINATOR' || !w || w.coordinatorId !== u.id) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לפרטי הכספים של הפעילות');
  }
  return workshopFinance(workshopId);
}

export async function setFacilitators(workshopId: number, input: z.infer<typeof facilitatorsSchema>) {
  if (!(await prisma.workshop.findUnique({ where: { id: workshopId } }))) throw notFound('הפעילות');
  const ids = input.facilitators.map((x) => x.vendorId);
  if (new Set(ids).size !== ids.length) throw fieldError('facilitators', 'אותו ספק מופיע פעמיים');
  if ((await prisma.vendor.count({ where: { id: { in: ids } } })) !== ids.length) throw fieldError('facilitators', 'ספק לא נמצא');
  await prisma.$transaction([
    prisma.workshopFacilitator.deleteMany({ where: { workshopId } }),
    ...input.facilitators.map((x) => prisma.workshopFacilitator.create({ data: { workshopId, vendorId: x.vendorId, sessionRate: x.sessionRate ?? null, paymentMethod: x.paymentMethod ?? null } })),
  ]);
  return workshopFinance(workshopId);
}
