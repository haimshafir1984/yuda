/**
 * טופס הזמנת הוצאות: איש צוות מזמין, מבקש או מדווח, ומנהלת הכספים מאשרת או דוחה.
 * רק אישור יוצר שורות הוצאה. כרטיס לספק חדש לא נוצר אוטומטית: פותחים אותו ידנית לפני האישור.
 * מלגת סיוע לחבר פתוחה רק למנהל הכללי. טופס הבונוס שייך לשכר ולא נבנה בשלב הזה.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentActorName, currentUser } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, saveFile } from '../files/fileStore';
import { todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToContact } from '../messaging/messageService';
import { amountNum, dateStr, dayOfNextMonth, fieldError, lastDayOfNextMonth, METHODS, money, monthOf, monthStr, optId, seesFinance } from './expenseService';
import { systemSubcategory } from './financeDefaults';

export const ORDER_KINDS = {
  VENDOR_ACTIVITY: 'תשלום לספק עבור פעילות',
  GENERAL: 'הוצאה שאינה קשורה לפעילות',
  REIMBURSEMENT: 'החזר הוצאות',
  VOLUNTEER_GRANT: 'מלגת סיוע תמורת התנדבות עבור חבר',
  ASSISTANCE: 'מלגת סיוע לחבר',
} as const;
export type OrderKind = keyof typeof ORDER_KINDS;
export const ORDER_STATUS = { PENDING: 'ממתינה לאישור', APPROVED: 'אושרה', REJECTED: 'לא אושרה' } as const;

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optStr = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

export const orderSchema = z.object({
  kind: z.enum(Object.keys(ORDER_KINDS) as [OrderKind, ...OrderKind[]], { errorMap: () => ({ message: 'יש לבחור מה מזמינים' }) }),
  /** תת הקטגוריה. במלגה תמורת התנדבות: תחום ההתנדבות */
  subcategoryId: optId,
  workshopId: optId,
  lines: z.array(z.object({ sessionId: optId, amount: amountNum })).min(1, 'יש להזין סכום').max(60),
  vendorId: optId,
  newVendor: z.object({ name: z.string().trim().max(200), contactName: optStr(100), phone: optStr(30) }).nullish(),
  details: optStr(3000),
  arrangement: z.preprocess(emptyToNull, z.enum(['ATTACHED', 'VENDOR_WILL_SEND']).nullable().optional()),
  arrangementEmail: optStr(200),
  arrangementNote: optStr(1000),
  fileIds: z.array(z.number().int().positive()).max(10).default([]),
  businessName: optStr(200),
  approvedBy: optStr(100),
  memberId: optId,
  months: z.number().int().min(1).max(36).default(1),
  firstMonth: z.preprocess(emptyToNull, monthStr.nullable().optional()),
});
export type OrderInput = z.infer<typeof orderSchema>;

export const approveSchema = z.object({
  bodyId: optId,
  vendorId: optId,
  method: z.preprocess(emptyToNull, z.enum(Object.keys(METHODS) as [string, ...string[]]).nullable().optional()),
  /** ריק: המועד לפי הכלל של סוג ההזמנה */
  dueDate: z.preprocess(emptyToNull, dateStr.nullable().optional()),
});
export const rejectSchema = z.object({ reason: z.string({ required_error: 'יש לכתוב סיבה' }).trim().min(1, 'יש לכתוב סיבה').max(1000) });

const canGrantAssistance = () => {
  const u = currentUser();
  return !u || u.role === 'GENERAL_MANAGER' || u.role === 'DEMO_ADMIN';
};
const isCoordinator = () => currentUser()?.role === 'PROGRAM_COORDINATOR';

/** פעילות פתוחה לדיווח: עוד לא הסתיימה, או שהסתיימה החודש. עד ה-5 לחודש פתוחות גם של החודש הקודם */
export function openForReport(sessionDates: string[], today = todayDateOnly()) {
  if (!sessionDates.length) return true;
  const last = [...sessionDates].sort().at(-1)!;
  const [y, m, d] = today.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1 - (d <= 5 ? 1 : 0), 1)).toISOString().slice(0, 10);
  return last >= from;
}

async function openActivities() {
  const u = currentUser();
  const rows = await prisma.workshop.findMany({
    where: { status: { not: 'CANCELLED' }, ...(isCoordinator() ? { coordinatorId: u!.id } : {}) },
    include: { sessions: { orderBy: { date: 'asc' } } },
    orderBy: { id: 'desc' },
  });
  return rows
    .map((w) => ({ id: w.id, name: w.name, sessions: w.sessions.map((s) => ({ id: s.id, date: toDateOnly(s.date)! })) }))
    .filter((w) => openForReport(w.sessions.map((s) => s.date)));
}

/** מה שהטופס צריך. מספקים ומחברים מוחזרים רק מזהה ושם */
export async function orderMeta() {
  const [activities, subcategories, vendors, members] = await Promise.all([
    openActivities(),
    prisma.expenseSubcategory.findMany({ where: { active: true, category: { in: ['GENERAL', 'ACTIVITY'] } }, orderBy: { id: 'asc' } }),
    prisma.vendor.findMany({ where: { kind: 'REGULAR' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.member.findMany({ select: { id: true, firstName: true, lastName: true }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }] }),
  ]);
  const kinds = Object.fromEntries(Object.entries(ORDER_KINDS).filter(([k]) => k !== 'ASSISTANCE' || canGrantAssistance()));
  return {
    kinds, activities,
    subcategories: subcategories.map((s) => ({ id: s.id, category: s.category, groupName: s.groupName, name: s.name })),
    vendors,
    members: members.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}` })),
  };
}

/** קובץ שמעלים לפני שליחת הטופס */
export const uploadOrderFile = (data: unknown, name: string) => saveFile({ data, name, category: 'EXPENSE_INVOICE', uploadedBy: currentActorName() });

async function subcategoryOf(id: number | null | undefined, category: 'GENERAL' | 'ACTIVITY') {
  const s = id ? await prisma.expenseSubcategory.findUnique({ where: { id } }) : null;
  if (!s || !s.active || s.category !== category) throw fieldError('subcategoryId', 'יש לבחור מהרשימה');
  return s.id;
}

async function prepare(input: OrderInput) {
  const kind = input.kind;
  if (kind === 'ASSISTANCE' && !canGrantAssistance()) throw new AppError(403, 'FORBIDDEN', 'מלגת סיוע לחבר פתוחה למנהל הכללי בלבד');
  const usesVendor = kind === 'VENDOR_ACTIVITY' || kind === 'GENERAL';
  const activityAllowed = kind === 'VENDOR_ACTIVITY' || kind === 'REIMBURSEMENT' || kind === 'VOLUNTEER_GRANT';
  const workshopId = activityAllowed ? input.workshopId ?? null : null;
  if (kind === 'VENDOR_ACTIVITY' && !workshopId) throw fieldError('workshopId', 'יש לבחור פעילות');
  // רכז של פעילות ספציפית מזמין רק עבור הפעילות שלו
  if (isCoordinator() && !workshopId) throw new AppError(403, 'FORBIDDEN', 'אפשר להזמין הוצאות רק עבור הפעילות שבאחריותך');

  let sessions: { id: number; date: string }[] = [];
  if (workshopId) {
    const activity = (await openActivities()).find((a) => a.id === workshopId);
    if (!activity) throw fieldError('workshopId', 'הפעילות לא פתוחה לדיווח, או שאינה באחריותך');
    sessions = activity.sessions;
  }
  if (input.lines.length > 1 && kind !== 'VENDOR_ACTIVITY') throw fieldError('lines', 'בסוג הזה מזינים סכום אחד');
  const lines = input.lines.map((l) => ({ sessionId: l.sessionId ?? null, amount: money(l.amount) }));
  if (kind === 'VENDOR_ACTIVITY' && sessions.length > 1) {
    if (lines.some((l) => !l.sessionId || !sessions.some((s) => s.id === l.sessionId))) throw fieldError('lines', 'בפעילות עם כמה מפגשים יש לבחור מפגש לכל סכום');
    if (new Set(lines.map((l) => l.sessionId)).size !== lines.length) throw fieldError('lines', 'אותו מפגש נבחר פעמיים');
  } else {
    if (lines.length > 1) throw fieldError('lines', 'בפעילות עם מפגש אחד מזינים סכום אחד');
    lines[0].sessionId = kind === 'VENDOR_ACTIVITY' ? sessions[0]?.id ?? null : null;
  }

  let subcategoryId: number;
  if (kind === 'ASSISTANCE') subcategoryId = (await systemSubcategory('ASSISTANCE_GRANT')).id;
  else subcategoryId = await subcategoryOf(input.subcategoryId, workshopId ? 'ACTIVITY' : 'GENERAL');

  const needsMember = kind === 'VOLUNTEER_GRANT' || kind === 'ASSISTANCE';
  if (needsMember && !(input.memberId && (await prisma.member.findUnique({ where: { id: input.memberId } })))) throw fieldError('memberId', 'יש לבחור חבר');

  if (usesVendor) {
    if (input.vendorId) {
      if (!(await prisma.vendor.findFirst({ where: { id: input.vendorId, kind: 'REGULAR' } }))) throw fieldError('vendorId', 'הספק לא נמצא');
    } else {
      const nv = input.newVendor;
      if (!nv?.name) throw fieldError('vendorId', 'יש לבחור ספק או להוסיף ספק חדש');
      if (!nv.phone) throw fieldError('newVendor.phone', 'יש להזין טלפון');
      if (kind === 'VENDOR_ACTIVITY' && !nv.contactName) throw fieldError('newVendor.contactName', 'יש להזין איש קשר');
      if (kind === 'VENDOR_ACTIVITY' && !input.details) throw fieldError('details', 'בספק חדש הפירוט חובה');
    }
    if (!input.arrangement) throw fieldError('arrangement', 'יש לבחור הסדר תשלום');
    if (input.arrangement === 'ATTACHED' && !input.fileIds.length) throw fieldError('fileIds', 'יש לצרף חשבונית או קבלה');
    if (input.arrangement === 'VENDOR_WILL_SEND' && !/^\S+@\S+\.\S+$/.test(input.arrangementEmail ?? '')) throw fieldError('arrangementEmail', 'יש להזין את כתובת המייל של הספק');
  }
  if (kind === 'REIMBURSEMENT') {
    if (!input.businessName) throw fieldError('businessName', 'יש להזין את שם העסק');
    if (!input.approvedBy) throw fieldError('approvedBy', 'יש לכתוב מי אישר');
    if (!input.fileIds.length) throw fieldError('fileIds', 'חובה לצרף חשבונית או קבלה');
  }
  if (['REIMBURSEMENT', 'VOLUNTEER_GRANT', 'ASSISTANCE'].includes(kind) && !input.details) throw fieldError('details', 'הפירוט חובה');
  if (kind === 'VOLUNTEER_GRANT') {
    const a = lines[0].amount;
    if (a < 200 || a > 3600 || a % 200 !== 0) throw fieldError('lines', 'הסכום בכפולות של 200, בין 200 ל-3600');
  }

  // במלגת סיוע לכמה חודשים: שורה לכל חודש
  let rows: { sessionId: number | null; amount: number; month: string | null }[] = lines.map((l) => ({ ...l, month: null }));
  if (kind === 'ASSISTANCE') {
    const first = input.firstMonth ?? monthOf(dayOfNextMonth(todayDateOnly(), 1));
    const [y, m] = first.split('-').map(Number);
    rows = Array.from({ length: input.months }, (_, i) => ({ sessionId: null, amount: lines[0].amount, month: new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7) }));
  }
  return { workshopId, subcategoryId, rows, usesVendor };
}

export async function createOrder(input: OrderInput) {
  const p = await prepare(input);
  const u = currentUser();
  const ordererName = currentActorName() ?? 'לא ידוע';
  const id = await prisma.$transaction(async (tx) => {
    const o = await tx.expenseOrder.create({
      data: {
        kind: input.kind, ordererId: u && u.id > 0 ? u.id : null, ordererName, subcategoryId: p.subcategoryId, workshopId: p.workshopId,
        memberId: input.kind === 'VOLUNTEER_GRANT' || input.kind === 'ASSISTANCE' ? input.memberId : null,
        vendorId: p.usesVendor ? input.vendorId ?? null : null,
        newVendorName: p.usesVendor && !input.vendorId ? input.newVendor!.name : null,
        newVendorContact: p.usesVendor && !input.vendorId ? input.newVendor!.contactName ?? null : null,
        newVendorPhone: p.usesVendor && !input.vendorId ? input.newVendor!.phone ?? null : null,
        businessName: input.kind === 'REIMBURSEMENT' ? input.businessName : null,
        details: input.details ?? null,
        arrangement: p.usesVendor ? input.arrangement : null,
        arrangementEmail: p.usesVendor && input.arrangement === 'VENDOR_WILL_SEND' ? input.arrangementEmail : null,
        arrangementNote: p.usesVendor ? input.arrangementNote ?? null : null,
        approvedByText: input.approvedBy ?? null,
        lines: { create: p.rows },
      },
    });
    if (input.fileIds.length) {
      // רק קבצים שעוד לא שויכו, ושהעלה אותם אותו משתמש
      const claimed = await tx.fileAsset.updateMany({
        where: { id: { in: input.fileIds }, category: 'EXPENSE_INVOICE', orderId: null, expenseId: null, uploadedBy: currentActorName() },
        data: { orderId: o.id },
      });
      if (claimed.count !== new Set(input.fileIds).size) throw fieldError('fileIds', 'אחד הקבצים לא נמצא. יש להעלות אותו שוב');
    }
    return o.id;
  });
  return getOrder(id);
}

type OrderRow = Prisma.ExpenseOrderGetPayload<{ include: { lines: true; files: true } }>;
const include = { lines: { orderBy: { id: 'asc' } }, files: { orderBy: { id: 'asc' } } } satisfies Prisma.ExpenseOrderInclude;

async function orderDtos(rows: OrderRow[]) {
  const ids = (pick: (o: OrderRow) => number | null) => [...new Set(rows.map(pick).filter((x): x is number => x !== null))];
  const [subs, workshops, members, vendors, expenses, sessions] = await Promise.all([
    prisma.expenseSubcategory.findMany(),
    prisma.workshop.findMany({ where: { id: { in: ids((o) => o.workshopId) } }, select: { id: true, name: true } }),
    prisma.member.findMany({ where: { id: { in: ids((o) => o.memberId) } }, select: { id: true, firstName: true, lastName: true } }),
    prisma.vendor.findMany({ where: { id: { in: ids((o) => o.vendorId) } }, select: { id: true, name: true } }),
    prisma.expense.findMany({ where: { orderId: { in: rows.map((o) => o.id) } }, select: { orderId: true, paidDate: true, cancelledAt: true } }),
    prisma.workshopSession.findMany({ where: { id: { in: rows.flatMap((o) => o.lines.map((l) => l.sessionId).filter((x): x is number => x !== null)) } } }),
  ]);
  return rows.map((o) => {
    const m = members.find((x) => x.id === o.memberId);
    const live = expenses.filter((e) => e.orderId === o.id && !e.cancelledAt);
    return {
      id: o.id, kind: o.kind as OrderKind, kindLabel: ORDER_KINDS[o.kind as OrderKind], status: o.status, statusLabel: ORDER_STATUS[o.status as keyof typeof ORDER_STATUS],
      paid: o.status === 'APPROVED' && live.length > 0 && live.every((e) => e.paidDate),
      ordererName: o.ordererName, createdAt: o.createdAt.toISOString(),
      subcategoryName: subs.find((s) => s.id === o.subcategoryId)?.name ?? '—',
      workshopId: o.workshopId, workshopName: workshops.find((w) => w.id === o.workshopId)?.name ?? null,
      memberName: m ? `${m.firstName} ${m.lastName}` : null,
      vendorId: o.vendorId, vendorName: vendors.find((v) => v.id === o.vendorId)?.name ?? null,
      newVendor: o.newVendorName ? { name: o.newVendorName, contactName: o.newVendorContact, phone: o.newVendorPhone } : null,
      businessName: o.businessName, details: o.details, arrangement: o.arrangement, arrangementEmail: o.arrangementEmail, arrangementNote: o.arrangementNote,
      approvedByText: o.approvedByText, rejectReason: o.rejectReason, decidedByName: o.decidedByName,
      lines: o.lines.map((l) => ({ sessionDate: toDateOnly(sessions.find((s) => s.id === l.sessionId)?.date) , month: l.month, amount: l.amount })),
      total: money(o.lines.reduce((s, l) => s + l.amount, 0)),
      files: o.files.map(fileDto),
    };
  });
}

async function loadOrder(id: number) {
  const o = await prisma.expenseOrder.findUnique({ where: { id }, include });
  if (!o) throw notFound('ההזמנה');
  return o;
}
async function getOrder(id: number) {
  return (await orderDtos([await loadOrder(id)]))[0];
}

/** "ההוצאות שהזמנתי" */
export async function myOrders() {
  const u = currentUser();
  const rows = await prisma.expenseOrder.findMany({
    where: u && u.id > 0 ? { ordererId: u.id } : { ordererName: currentActorName() ?? 'לא ידוע' },
    include, orderBy: { id: 'desc' },
  });
  return orderDtos(rows);
}

export async function allOrders(status?: string) {
  return orderDtos(await prisma.expenseOrder.findMany({ where: status ? { status } : {}, include, orderBy: { id: 'desc' } }));
}

const requireDecider = () => {
  if (!seesFinance()) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לאשר הזמנות');
};

export async function approveOrder(id: number, input: z.infer<typeof approveSchema>) {
  requireDecider();
  const o = await loadOrder(id);
  if (o.status !== 'PENDING') throw new AppError(409, 'DECIDED', 'ההזמנה כבר טופלה');
  const usesVendor = o.kind === 'VENDOR_ACTIVITY' || o.kind === 'GENERAL';

  const vendorId = usesVendor ? input.vendorId ?? o.vendorId : null;
  const vendor = vendorId ? await prisma.vendor.findUnique({ where: { id: vendorId } }) : null;
  if (usesVendor && !vendor) throw fieldError('vendorId', 'לפני האישור יש לפתוח כרטיס לספק ולבחור אותו');

  const method = input.method ?? (o.kind === 'REIMBURSEMENT' ? 'CHECK' : null);
  const noBody = method === 'BARTER' || method === 'IN_KIND';
  const body = input.bodyId ? await prisma.financialBody.findFirst({ where: { id: input.bodyId, active: true } }) : null;
  if (!noBody && !body) throw fieldError('bodyId', 'יש לבחור גוף פיננסי לפני האישור');

  const member = o.memberId ? await prisma.member.findUnique({ where: { id: o.memberId } }) : null;
  if (o.memberId && !member) throw notFound('החבר');
  const sessions = await prisma.workshopSession.findMany({ where: { workshopId: o.workshopId ?? -1 }, orderBy: { date: 'asc' } });
  const created = toDateOnly(o.createdAt)!;
  const today = todayDateOnly();
  const volunteer = o.kind === 'VOLUNTEER_GRANT' ? await systemSubcategory(o.workshopId ? 'VOLUNTEER_LINKED' : 'VOLUNTEER_UNLINKED') : null;

  const rows = o.lines.map((l) => {
    const session = sessions.find((s) => s.id === l.sessionId) ?? (o.workshopId ? sessions.at(-1) : undefined);
    const activityDate = toDateOnly(session?.date);
    // מועד ברירת המחדל: לספקים 18 בחודש שאחרי הפעילות, להחזר סוף החודש הבא, למלגות ה-8 (אז נאספים השיקים)
    const byRule =
      o.kind === 'REIMBURSEMENT' ? lastDayOfNextMonth(created)
      : o.kind === 'ASSISTANCE' ? `${l.month}-08`
      : o.kind === 'VOLUNTEER_GRANT' ? dayOfNextMonth(activityDate ?? created, 8)
      : dayOfNextMonth(activityDate ?? today, 18);
    return {
      month: l.month ?? monthOf(activityDate ?? created),
      dueDate: input.dueDate ?? byRule,
      amount: l.amount,
      subcategoryId: volunteer?.id ?? o.subcategoryId,
      volunteerAreaId: volunteer ? o.subcategoryId : null,
      description: o.details,
      workshopId: o.workshopId, sessionId: l.sessionId, memberId: o.memberId, orderId: o.id,
      payeeType: vendor ? 'VENDOR' : o.kind === 'REIMBURSEMENT' ? 'STAFF' : 'MEMBER',
      vendorId: vendor?.id ?? null,
      payeeName: vendor?.name ?? (member ? `${member.firstName} ${member.lastName}` : o.ordererName),
      ordererName: o.ordererName,
      payerName: o.kind === 'REIMBURSEMENT' ? o.ordererName : null,
      notes: o.kind === 'REIMBURSEMENT' ? `עסק: ${o.businessName}` : null,
      bodyId: noBody ? null : body!.id,
      method,
      createdByName: currentActorName(),
    };
  });

  await prisma.$transaction(async (tx) => {
    // עדכון מותנה: שני אישורים במקביל לא ייצרו שורות כפולות
    const done = await tx.expenseOrder.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', vendorId, decidedByName: currentActorName(), decidedAt: new Date() } });
    if (!done.count) throw new AppError(409, 'DECIDED', 'ההזמנה כבר טופלה');
    for (const data of rows) await tx.expense.create({ data });
  });
  return getOrder(id);
}

export async function rejectOrder(id: number, reason: string) {
  requireDecider();
  const o = await loadOrder(id);
  const done = await prisma.expenseOrder.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', rejectReason: reason, decidedByName: currentActorName(), decidedAt: new Date() } });
  if (!done.count) throw new AppError(409, 'DECIDED', 'ההזמנה כבר טופלה');
  // התראה מיידית למזמין. בלי כתובת מייל למשתמש ההודעה נרשמת כ"לא נשלחה", והסיבה מופיעה ב"ההוצאות שהזמנתי"
  const orderer = o.ordererId ? await prisma.appUser.findUnique({ where: { id: o.ordererId } }) : null;
  await sendToContact(
    { name: o.ordererName, email: orderer?.email ?? null, phone: null },
    'finance.order.rejected',
    { סוג: ORDER_KINDS[o.kind as OrderKind], סיבה: reason },
    { type: 'EXPENSE_ORDER', id },
  );
  return getOrder(id);
}
