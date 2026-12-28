/**
 * ניהול משתמשי הדגמה ובדיקות: הוספה, שינוי תפקידים והשבתה, בלי מייל וסיסמה.
 * זמין רק במצב הדגמה ובמצב בדיקות. בשרת אמיתי משתמשים מנוהלים בחשבונות (accountService).
 * השם קבוע: הוא משמש לשיוך רשומות, ומשתמשי ברירת המחדל נוצרים מחדש לפי שם.
 */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { REAL_ROLES, accountDto } from './accountService';
import { isReal, isTest } from './config';
import { AuthUser } from './context';
import { Role } from './permissions';
import { withRoles } from './roles';

const roleEnum = z.enum(REAL_ROLES as [Role, ...Role[]], { errorMap: () => ({ message: 'יש לבחור תפקיד' }) });
export const quickCreateSchema = z.object({
  name: z.string().trim().min(2, 'יש להזין שם').max(80),
  role: roleEnum,
  extraRoles: z.array(roleEnum).max(REAL_ROLES.length).default([]),
});
export const quickUpdateSchema = z.object({ role: roleEnum.optional(), extraRoles: z.array(roleEnum).max(REAL_ROLES.length).optional(), active: z.boolean().optional() });

export const assertDemoMode = () => {
  if (isReal() && !isTest()) throw new AppError(404, 'NOT_FOUND', 'הנתיב לא נמצא');
};
const extrasOf = (role: string, list: Role[]) => [...new Set(list)].filter((r) => r !== role).map((r) => ({ role: r }));

export async function quickCreate(input: z.infer<typeof quickCreateSchema>) {
  if (await prisma.appUser.findUnique({ where: { name: input.name } })) throw new AppError(409, 'USER_EXISTS', 'כבר קיים משתמש בשם הזה');
  const { extraRoles, ...fields } = input;
  const u = await prisma.appUser.create({ data: { ...fields, extraRoles: { create: extrasOf(input.role, extraRoles) } }, include: withRoles });
  return accountDto(u);
}

export async function quickUpdate(id: number, input: z.infer<typeof quickUpdateSchema>, by: AuthUser) {
  const u = await prisma.appUser.findUnique({ where: { id }, include: withRoles });
  if (!u || u.role === 'DEMO_ADMIN' || !u.systemAccess) throw notFound('המשתמש');
  if (id === by.id) throw new AppError(409, 'SELF_CHANGE', 'אי אפשר לשנות את התפקיד או להשבית את המשתמש של עצמך');
  const role = input.role ?? (u.role as Role);
  const extras = extrasOf(role, input.extraRoles ?? u.extraRoles.map((x) => x.role as Role));
  await prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId: id } }),
    prisma.appUser.update({ where: { id }, data: { role, ...(input.active !== undefined ? { active: input.active } : {}), extraRoles: { create: extras } } }),
  ]);
  return accountDto((await prisma.appUser.findUnique({ where: { id }, include: withRoles }))!);
}
