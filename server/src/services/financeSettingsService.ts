/** הגדרות הכספים: גופים פיננסיים, תתי קטגוריות והוצאות קבועות */
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly } from '../lib/dates';
import { amountNum, fieldError, METHODS, money, monthOf, monthStr, optId } from './expenseService';
import { CATEGORIES } from './financeDefaults';

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optStr = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());
const name = z.string().trim().min(1, 'יש להזין שם').max(120);

export const bodySchema = z.object({ name, active: z.boolean().default(true) });
export const subcategorySchema = z.object({ category: z.enum(['GENERAL', 'ACTIVITY', 'ASSISTANCE']), name, groupName: optStr(80), active: z.boolean().default(true) });
export const subcategoryUpdateSchema = z.object({ name, groupName: optStr(80), active: z.boolean().default(true) });

export const recurringSchema = z.object({
  subcategoryId: z.number({ required_error: 'יש לבחור תת קטגוריה' }).int().positive(),
  description: optStr(500),
  vendorId: optId,
  payeeName: optStr(200),
  bodyId: optId,
  method: z.preprocess(emptyToNull, z.enum(Object.keys(METHODS) as [string, ...string[]]).nullable().optional()),
  /** ריק = סכום משתנה */
  amount: z.preprocess(emptyToNull, amountNum.nullable().optional()),
  everyMonths: z.union([z.literal(1), z.literal(2)]).default(1),
  startMonth: monthStr,
  dayOfMonth: z.number().int().min(1).max(28).default(18),
  active: z.boolean().default(true),
});

export async function financeMeta() {
  const [bodies, subcategories, vendors, workshops, members, cycles] = await Promise.all([
    prisma.financialBody.findMany({ orderBy: { id: 'asc' } }),
    prisma.expenseSubcategory.findMany({ orderBy: { id: 'asc' } }),
    prisma.vendor.findMany({ select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } }),
    prisma.workshop.findMany({ select: { id: true, name: true, sessions: { select: { id: true, date: true }, orderBy: { date: 'asc' } } }, orderBy: { id: 'desc' } }),
    prisma.member.findMany({ select: { id: true, firstName: true, lastName: true }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }] }),
    prisma.scholarshipCycle.findMany({ select: { id: true, name: true, year: true, sessions: { where: { kind: 'BONDING' }, select: { id: true, name: true, date: true }, orderBy: { date: 'asc' } } }, orderBy: { id: 'desc' } }),
  ]);
  return {
    categories: CATEGORIES,
    methods: METHODS,
    bodies,
    subcategories: subcategories.map((s) => ({ id: s.id, category: s.category, groupName: s.groupName, name: s.name, active: s.active, system: s.systemKey !== null })),
    vendors,
    workshops: workshops.map((w) => ({ id: w.id, name: w.name, sessions: w.sessions.map((s) => ({ id: s.id, date: s.date.toISOString().slice(0, 10) })) })),
    members: members.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}` })),
    cycles: cycles.map((c) => ({ id: c.id, name: `${c.name} ${c.year}`, cohesionDays: c.sessions.map((s) => ({ id: s.id, name: s.name ?? s.date })) })),
  };
}

export async function createBody(input: z.infer<typeof bodySchema>) {
  if (await prisma.financialBody.findUnique({ where: { name: input.name } })) throw fieldError('name', 'גוף בשם הזה כבר קיים');
  await prisma.financialBody.create({ data: input });
  return financeMeta();
}

/** גוף פיננסי לא נמחק: הופכים אותו ללא פעיל */
export async function updateBody(id: number, input: z.infer<typeof bodySchema>) {
  if (!(await prisma.financialBody.findUnique({ where: { id } }))) throw notFound('הגוף הפיננסי');
  const same = await prisma.financialBody.findUnique({ where: { name: input.name } });
  if (same && same.id !== id) throw fieldError('name', 'גוף בשם הזה כבר קיים');
  await prisma.financialBody.update({ where: { id }, data: input });
  return financeMeta();
}

export async function createSubcategory(input: z.infer<typeof subcategorySchema>) {
  if (await prisma.expenseSubcategory.findFirst({ where: { category: input.category, name: input.name } })) throw fieldError('name', 'תת קטגוריה בשם הזה כבר קיימת');
  await prisma.expenseSubcategory.create({ data: { ...input, groupName: input.groupName ?? null } });
  return financeMeta();
}

export async function updateSubcategory(id: number, input: z.infer<typeof subcategoryUpdateSchema>) {
  const s = await prisma.expenseSubcategory.findUnique({ where: { id } });
  if (!s) throw notFound('תת הקטגוריה');
  const same = await prisma.expenseSubcategory.findFirst({ where: { category: s.category, name: input.name } });
  if (same && same.id !== id) throw fieldError('name', 'תת קטגוריה בשם הזה כבר קיימת');
  if (s.systemKey && !input.active) throw new AppError(409, 'SYSTEM', 'המערכת משתמשת בתת הקטגוריה הזאת, ולכן אי אפשר לכבות אותה');
  await prisma.expenseSubcategory.update({ where: { id }, data: { ...input, groupName: input.groupName ?? null } });
  return financeMeta();
}

/** מחיקה רק אם אין שום שורה שקשורה לתת הקטגוריה */
export async function deleteSubcategory(id: number) {
  const s = await prisma.expenseSubcategory.findUnique({ where: { id } });
  if (!s) throw notFound('תת הקטגוריה');
  if (s.systemKey) throw new AppError(409, 'SYSTEM', 'המערכת משתמשת בתת הקטגוריה הזאת');
  const used =
    (await prisma.expense.count({ where: { OR: [{ subcategoryId: id }, { volunteerAreaId: id }] } })) +
    (await prisma.expenseOrder.count({ where: { subcategoryId: id } })) +
    (await prisma.recurringExpense.count({ where: { subcategoryId: id } }));
  if (used) throw new AppError(409, 'IN_USE', 'אי אפשר למחוק: יש שורות שקשורות לתת הקטגוריה. אפשר להפוך אותה ללא פעילה');
  await prisma.expenseSubcategory.delete({ where: { id } });
  return financeMeta();
}

// ---------- הוצאות קבועות ----------

export async function listRecurring() {
  const [rows, subs] = await Promise.all([prisma.recurringExpense.findMany({ orderBy: { id: 'asc' } }), prisma.expenseSubcategory.findMany()]);
  return rows.map((r) => ({ ...r, subcategoryName: subs.find((s) => s.id === r.subcategoryId)?.name ?? '—' }));
}

async function recurringData(input: z.infer<typeof recurringSchema>) {
  const sub = await prisma.expenseSubcategory.findUnique({ where: { id: input.subcategoryId } });
  if (!sub || sub.category !== 'GENERAL') throw fieldError('subcategoryId', 'הוצאה קבועה היא הוצאה כללית');
  const vendor = input.vendorId ? await prisma.vendor.findUnique({ where: { id: input.vendorId } }) : null;
  if (input.vendorId && !vendor) throw fieldError('vendorId', 'הספק לא נמצא');
  const payeeName = vendor?.name ?? input.payeeName;
  if (!payeeName) throw fieldError('payeeName', 'יש לבחור ספק או להזין מקבל תשלום');
  if (input.bodyId && !(await prisma.financialBody.findUnique({ where: { id: input.bodyId } }))) throw fieldError('bodyId', 'הגוף הפיננסי לא נמצא');
  return {
    subcategoryId: sub.id, description: input.description ?? null, vendorId: vendor?.id ?? null, payeeName, bodyId: input.bodyId ?? null, method: input.method ?? null,
    amount: input.amount == null ? null : money(input.amount), everyMonths: input.everyMonths, startMonth: input.startMonth, dayOfMonth: input.dayOfMonth, active: input.active,
  };
}

export async function createRecurring(input: z.infer<typeof recurringSchema>) {
  await prisma.recurringExpense.create({ data: await recurringData(input) });
  return listRecurring();
}

/** שינוי משפיע רק על שורות שייווצרו מעכשיו */
export async function updateRecurring(id: number, input: z.infer<typeof recurringSchema>) {
  if (!(await prisma.recurringExpense.findUnique({ where: { id } }))) throw notFound('ההוצאה הקבועה');
  await prisma.recurringExpense.update({ where: { id }, data: await recurringData(input) });
  return listRecurring();
}

/**
 * יוצר את השורות עד סוף השנה הקלנדרית, מהחודש הנוכחי. כל שורה מחכה למעבר ולאישור.
 * בטוח להרצה חוזרת: לכל הוצאה קבועה שורה אחת לחודש, וגם שורה שבוטלה לא נוצרת שוב.
 */
export async function generateYear(year: number) {
  const current = monthOf(todayDateOnly());
  const templates = await prisma.recurringExpense.findMany({ where: { active: true } });
  let created = 0;
  for (const t of templates) {
    const [startYear, startMonth] = t.startMonth.split('-').map(Number);
    for (let m = 1; m <= 12; m++) {
      const month = `${year}-${String(m).padStart(2, '0')}`;
      const since = (year - startYear) * 12 + (m - startMonth);
      if (month < current || since < 0 || since % t.everyMonths !== 0) continue;
      if (await prisma.expense.findFirst({ where: { recurringId: t.id, month } })) continue;
      await prisma.expense.create({
        data: {
          month, dueDate: `${month}-${String(t.dayOfMonth).padStart(2, '0')}`, amount: t.amount, subcategoryId: t.subcategoryId, description: t.description,
          recurringId: t.id, needsReview: true, payeeType: t.vendorId ? 'VENDOR' : 'STAFF', vendorId: t.vendorId, payeeName: t.payeeName,
          bodyId: t.bodyId, method: t.method, createdByName: currentActorName(),
        },
      });
      created += 1;
    }
  }
  return { created };
}
