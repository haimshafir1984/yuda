/**
 * כמה תפקידים לאדם אחד. AppUser.role הוא התפקיד הראשי, והנוספים בטבלת UserRole.
 * ההרשאות הן תמיד לפי תפקיד אחד, זה שנבחר כרגע, ולא חיבור של כל התפקידים.
 * מי שיש לו תפקיד אחד נכנס איתו. מי שיש לו כמה חייב לבחור, ועד אז אין לו גישה לשום אזור.
 */
import { Prisma } from '@prisma/client';
import { Role, ROLE_LABEL, isRole } from './permissions';

export const withRoles = { extraRoles: { orderBy: { id: 'asc' } } } satisfies Prisma.AppUserInclude;
export type UserRoles = { role: string; extraRoles: { role: string }[] };

/** כל התפקידים של המשתמש, הראשי ראשון */
export const rolesOf = (u: UserRoles): Role[] => [...new Set([u.role, ...u.extraRoles.map((x) => x.role)])].filter(isRole);

export const roleLabels = (roles: Role[]) => roles.map((r) => ROLE_LABEL[r]).join(', ');

/** התפקיד הפעיל לפי הבחירה. בחירה שאינה מהתפקידים של המשתמש לא נחשבת */
export function activeRole(roles: Role[], chosen: string | null | undefined): { role: Role; rolePending: boolean } {
  const picked = roles.find((r) => r === chosen);
  if (picked) return { role: picked, rolePending: false };
  return { role: roles[0], rolePending: roles.length > 1 };
}

/** תנאי חיפוש: משתמשים שאחד מהתפקידים שלהם נמצא ברשימה */
export const hasAnyRole = (roles: Role[]): Prisma.AppUserWhereInput => ({ OR: [{ role: { in: roles } }, { extraRoles: { some: { role: { in: roles } } } }] });
