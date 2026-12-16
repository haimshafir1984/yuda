/**
 * הכנסות (גל 5ג, ליבה): "יחידת הכנסה" (תמיכה, תרומה, תרומה בשווה כסף, שווה כסף, ברטר) ושורות ההכנסה שלה.
 * שורה נעשית הכנסה בפועל רק בסימון ידני. בברטר ובשווה כסף לא זז כסף: נוצרות יחד שורת הכנסה ושורת הוצאה.
 * שום שורה לא נמחקת: ביטול שומר אותה.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly } from '../lib/dates';
import { amountNum, dateStr, fieldError, money, monthOf, optId } from './expenseService';

export const KINDS = { SUPPORT: 'תמיכה', DONATION: 'תרומה כספית', IN_KIND_DONATION: 'תרומה בשווה כסף', IN_KIND: 'שווה כסף', BARTER: 'ברטר עם ספק' } as const;
export type IncomeKind = keyof typeof KINDS;
export const SUPPORT_STATUS = { WAITING_PLAN: 'ממתין להגשת תכנית', WAITING_APPROVAL: 'ממתין לאישור', ACTIVE: 'מתקיים כעת', FINISHED: 'הסתיים' } as const;
export const INCOME_METHODS = { TRANSFER: 'העברה בנקאית', CHECK: 'שיק', CASH: 'מזומן', CREDIT: 'אשראי' } as const;
/** סוגים שאין בהם תנועת כסף */
const IN_VALUE: string[] = ['BARTER', 'IN_KIND', 'IN_KIND_DONATION'];

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optStr = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());
const method = z.preprocess(emptyToNull, z.enum(Object.keys(INCOME_METHODS) as [string, ...string[]]).nullable().optional());
const optDate = z.preprocess(emptyToNull, dateStr.nullable().optional());
const name = z.string({ required_error: 'יש להזין שם' }).trim().min(1, 'יש להזין שם').max(200);

export const fundSchema = z.object({ name, contacts: optStr(1000), notes: optStr(2000) });
export const partySchema = z.object({
  name, role: z.enum(['DONOR', 'SUPPORTER']), type: z.enum(['PERSON', 'BUSINESS', 'MEMBER', 'STAFF']), contacts: optStr(1000),
});
export const paymentSchema = z.object({ date: dateStr, amount: amountNum });
export const unitSchema = z.object({
  kind: z.enum(Object.keys(KINDS) as [IncomeKind, ...IncomeKind[]], { required_error: 'יש לבחור סוג הכנסה' }),
  title: optStr(200),
  description: optStr(2000),
  amount: amountNum,
  fundId: optId,
  partyId: optId,
  vendorId: optId,
  startDate: optDate,
  endDate: optDate,
  payments: z.array(paymentSchema).max(60).optional(),
  date: optDate,
  received: z.boolean().optional(),
  method,
  bodyId: optId,
  receipt: optStr(60),
  /** בברטר ובשווה כסף: תת הקטגוריה של שורת ההוצאה */
  subcategoryId: optId,
  workshopId: optId,
});
export const receiveSchema = z.object({ receivedDate: dateStr, bodyId: optId, method, receipt: optStr(60) });
export const statusSchema = z.object({ status: z.enum(Object.keys(SUPPORT_STATUS) as [string, ...string[]]) });

const include = { lines: { orderBy: [{ date: 'asc' }, { id: 'asc' }] }, fund: true, party: true } satisfies Prisma.IncomeUnitInclude;
type Unit = Prisma.IncomeUnitGetPayload<{ include: typeof include }>;

const lineStatus = (l: { cancelledAt: Date | null; receivedDate: string | null; date: string }, today: string) =>
  l.cancelledAt ? 'CANCELLED' : l.receivedDate ? 'RECEIVED' : l.date > today ? 'FUTURE' : 'AWAITING_CONFIRM';

async function dtos(units: Unit[]) {
  const [vendors, bodies, workshops] = await Promise.all([
    prisma.vendor.findMany({ where: { id: { in: units.flatMap((u) => (u.vendorId ? [u.vendorId] : [])) } }, select: { id: true, name: true } }),
    prisma.financialBody.findMany(),
    prisma.workshop.findMany({ where: { id: { in: units.flatMap((u) => (u.workshopId ? [u.workshopId] : [])) }, hiddenAt: undefined }, select: { id: true, name: true } }),
  ]);
  const today = todayDateOnly();
  return units.map((u) => {
    const lines = u.lines.map((l) => ({
      id: l.id, date: l.date, month: l.month, amount: l.amount, receivedDate: l.receivedDate, status: lineStatus(l, today),
      bodyId: l.bodyId, bodyName: bodies.find((b) => b.id === l.bodyId)?.name ?? null, method: l.method, receipt: l.receipt,
    }));
    return {
      id: u.id, kind: u.kind as IncomeKind, kindLabel: KINDS[u.kind as IncomeKind], title: u.title, description: u.description, amount: u.amount,
      fundId: u.fundId, fundName: u.fund?.name ?? null, partyId: u.partyId, partyName: u.party?.name ?? null,
      vendorId: u.vendorId, vendorName: vendors.find((v) => v.id === u.vendorId)?.name ?? null,
      status: u.status, statusLabel: u.status ? SUPPORT_STATUS[u.status as keyof typeof SUPPORT_STATUS] : null,
      workshopId: u.workshopId, workshopName: workshops.find((w) => w.id === u.workshopId)?.name ?? null,
      startDate: u.startDate, endDate: u.endDate, expenseId: u.expenseId, cancelled: !!u.cancelledAt,
      received: money(lines.reduce((s, l) => s + (l.status === 'RECEIVED' ? l.amount : 0), 0)),
      lines,
    };
  });
}

const getUnit = async (id: number) => {
  const u = await prisma.incomeUnit.findUnique({ where: { id }, include });
  if (!u) throw notFound('כרטיס ההכנסה');
  return (await dtos([u]))[0];
};
const requireActive = async (id: number) => {
  const u = await prisma.incomeUnit.findUnique({ where: { id } });
  if (!u) throw notFound('כרטיס ההכנסה');
  if (u.cancelledAt) throw new AppError(409, 'CANCELLED', 'הכרטיס בוטל');
  return u;
};

export async function overview() {
  const [units, funds, parties] = await Promise.all([
    prisma.incomeUnit.findMany({ include, orderBy: { id: 'desc' } }),
    prisma.fund.findMany({ orderBy: { name: 'asc' } }),
    prisma.incomeParty.findMany({ orderBy: { name: 'asc' } }),
  ]);
  return { units: await dtos(units), funds, parties, kinds: KINDS, supportStatuses: SUPPORT_STATUS, methods: INCOME_METHODS };
}

export async function createFund(input: z.infer<typeof fundSchema>) {
  if (await prisma.fund.findUnique({ where: { name: input.name } })) throw fieldError('name', 'כבר יש קרן בשם הזה');
  return prisma.fund.create({ data: input });
}
export const createParty = (input: z.infer<typeof partySchema>) => prisma.incomeParty.create({ data: input });

/** השדות שחובה למלא תלויים בסוג ההכנסה */
async function check(input: z.infer<typeof unitSchema>) {
  const fields: Record<string, string> = {};
  const [fund, party, vendor, sub] = await Promise.all([
    input.fundId ? prisma.fund.findUnique({ where: { id: input.fundId } }) : null,
    input.partyId ? prisma.incomeParty.findUnique({ where: { id: input.partyId } }) : null,
    input.vendorId ? prisma.vendor.findUnique({ where: { id: input.vendorId } }) : null,
    input.subcategoryId ? prisma.expenseSubcategory.findUnique({ where: { id: input.subcategoryId } }) : null,
  ]);
  if (input.kind === 'SUPPORT') {
    if (!fund) fields.fundId = 'יש לבחור קרן';
    if (!input.title) fields.title = 'חייבים לתת שם לתמיכה';
  } else {
    if (!input.date) fields.date = 'יש לבחור תאריך';
    if (input.kind === 'BARTER') { if (!vendor) fields.vendorId = 'יש לבחור ספק'; }
    else if (input.kind === 'IN_KIND') { if (!party && !vendor) fields.partyId = 'יש לבחור גורם תומך'; }
    else if (!party) fields.partyId = 'יש לבחור תורם';
  }
  if (IN_VALUE.includes(input.kind)) {
    if (!sub || !['GENERAL', 'ACTIVITY'].includes(sub.category)) fields.subcategoryId = 'יש לבחור תת קטגוריה לשורת ההוצאה';
    else if (sub.category === 'ACTIVITY' && !input.workshopId) fields.workshopId = 'הוצאה פר פעילות חייבת שיוך לפעילות';
    if (input.date && input.date > todayDateOnly()) fields.date = 'שווה כסף וברטר נרשמים אחרי שהתקבלו';
  }
  const colored = ['DONATION', 'IN_KIND_DONATION'].includes(input.kind) ? input.workshopId ?? null : null;
  if (colored && !(await prisma.workshop.findUnique({ where: { id: colored } }))) fields.workshopId = 'הפעילות לא נמצאה';
  if (Object.keys(fields).length) throw new AppError(400, 'VALIDATION', Object.values(fields)[0], { fields });
  // להוצאה כללית אין שיוך לפעילות, גם כשהתרומה עצמה צבועה
  return { party, vendor, colored, expenseWorkshopId: sub?.category === 'ACTIVITY' ? input.workshopId ?? null : null };
}

export async function createUnit(input: z.infer<typeof unitSchema>) {
  const { party, vendor, colored, expenseWorkshopId } = await check(input);
  const inValue = IN_VALUE.includes(input.kind);
  const title = input.title || party?.name || vendor?.name || KINDS[input.kind];
  const amount = money(input.amount);
  const payments = input.kind === 'SUPPORT' ? input.payments ?? [] : [{ date: input.date!, amount }];
  const received = inValue || (input.kind === 'DONATION' && !!input.received);
  const id = await prisma.$transaction(async (tx) => {
    let expenseId: number | null = null;
    if (inValue) {
      const e = await tx.expense.create({
        data: {
          month: monthOf(input.date!), dueDate: input.date!, paidDate: input.date!, amount, subcategoryId: input.subcategoryId!,
          workshopId: expenseWorkshopId, description: input.description ?? title, payeeType: 'VENDOR', vendorId: vendor?.id ?? null,
          payeeName: vendor?.name ?? party!.name, method: input.kind === 'BARTER' ? 'BARTER' : 'IN_KIND', createdByName: currentActorName(),
        },
      });
      expenseId = e.id;
    }
    const unit = await tx.incomeUnit.create({
      data: {
        kind: input.kind, title, description: input.description ?? null, amount,
        fundId: input.kind === 'SUPPORT' ? input.fundId! : null, partyId: party?.id ?? null, vendorId: vendor?.id ?? null,
        status: input.kind === 'SUPPORT' ? 'WAITING_PLAN' : null, startDate: input.startDate ?? null, endDate: input.endDate ?? null,
        expenseId, workshopId: colored, createdByName: currentActorName(),
        lines: {
          create: payments.map((p) => ({
            date: p.date, month: monthOf(p.date), amount: money(p.amount),
            receivedDate: received ? p.date : null, method: received && !inValue ? input.method ?? null : null,
            bodyId: received && !inValue ? input.bodyId ?? null : null, receipt: received ? input.receipt ?? null : null,
          })),
        },
      },
    });
    return unit.id;
  });
  return getUnit(id);
}

export async function addLine(unitId: number, input: z.infer<typeof paymentSchema>) {
  const u = await requireActive(unitId);
  if (IN_VALUE.includes(u.kind)) throw new AppError(409, 'NO_MORE_LINES', 'לברטר ולשווה כסף יש שורה אחת, יחד עם שורת ההוצאה');
  await prisma.incomeLine.create({ data: { unitId, date: input.date, month: monthOf(input.date), amount: money(input.amount) } });
  return getUnit(unitId);
}

const openLine = async (id: number) => {
  const l = await prisma.incomeLine.findUnique({ where: { id }, include: { unit: true } });
  if (!l) throw notFound('שורת ההכנסה');
  if (l.cancelledAt) throw new AppError(409, 'CANCELLED', 'השורה בוטלה');
  if (l.receivedDate) throw new AppError(409, 'RECEIVED', 'השורה כבר סומנה כהתקבלה');
  return l;
};

export async function receiveLine(id: number, input: z.infer<typeof receiveSchema>) {
  const l = await openLine(id);
  if (input.bodyId && !(await prisma.financialBody.findUnique({ where: { id: input.bodyId } }))) throw fieldError('bodyId', 'הגוף הפיננסי לא קיים');
  await prisma.incomeLine.update({ where: { id }, data: { receivedDate: input.receivedDate, bodyId: input.bodyId ?? null, method: input.method ?? null, receipt: input.receipt ?? null } });
  return getUnit(l.unitId);
}

export async function cancelLine(id: number) {
  const l = await openLine(id);
  await prisma.incomeLine.update({ where: { id }, data: { cancelledAt: new Date() } });
  return getUnit(l.unitId);
}

/** ביטול כרטיס: כל השורות ושורת ההוצאה המקושרת מסומנות כמבוטלות, ושום דבר לא נמחק */
export async function cancelUnit(id: number) {
  const u = await requireActive(id);
  const now = new Date();
  await prisma.$transaction([
    prisma.incomeUnit.update({ where: { id }, data: { cancelledAt: now } }),
    prisma.incomeLine.updateMany({ where: { unitId: id, cancelledAt: null }, data: { cancelledAt: now } }),
    prisma.expense.updateMany({ where: { id: u.expenseId ?? -1 }, data: { cancelledAt: now, cancelReason: 'בוטל כרטיס ההכנסה' } }),
  ]);
  return getUnit(id);
}

export async function setSupportStatus(id: number, status: string) {
  const u = await requireActive(id);
  if (u.kind !== 'SUPPORT') throw new AppError(409, 'NOT_A_SUPPORT', 'סטטוס כזה יש רק לתמיכה');
  await prisma.incomeUnit.update({ where: { id }, data: { status } });
  return getUnit(id);
}
