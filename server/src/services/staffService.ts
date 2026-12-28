/**
 * כרטיס איש צוות: סטטוס, פרטי קשר, תפקידים, תעודות והכשרות, הערות, קישור לכרטיס חבר, והזמנות והחזרים.
 * הסטטוס והתפקידים נערכים במסך המשתמשים בהגדרות. שורות שכר ובונוסים לא נבנו (שאלה לאפיון).
 * יש גם אנשי צוות בלי גישה למערכת (systemAccess=false): אין להם הרשאות והם לא יכולים להיכנס.
 */
import { z } from 'zod';
import * as accounts from '../auth/accountService';
import { isReal, isTest } from '../auth/config';
import { currentActorName, currentUser } from '../auth/context';
import * as demoUsers from '../auth/demoUsers';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, readFile, saveFile } from '../files/fileStore';
import { ROLE_LABEL, Role } from '../auth/permissions';
import { rolesOf, withRoles } from '../auth/roles';
import { normalizePhone } from '../lib/phone';
import { assertNotOnProbation } from './probationService';

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
export const staffUpdateSchema = z.object({ phone: text(30), notes: text(4000), jobTitle: text(80), memberId: z.number().int().positive().nullish() });

export const staffCreateSchema = z.object({
  memberId: z.number().int().positive().nullish(),
  name: text(80),
  phone: text(30),
  email: z.string().trim().toLowerCase().max(200).email('כתובת מייל לא תקינה').or(z.literal('')).nullish().transform((v) => v || null),
  jobTitle: text(80),
  systemAccess: z.boolean({ required_error: 'יש לבחור אם יש גישה למערכת' }),
  role: z.string().nullish(),
  extraRoles: z.array(z.string()).max(20).default([]),
});

type MemberContact = { id: number; firstName: string; lastName: string; phone: string | null; email: string | null };
const memberContact = { id: true, firstName: true, lastName: true, phone: true, email: true } as const;

// למי שהוא גם חבר, טלפון ומייל שלא נשמרו אצל איש הצוות מגיעים מכרטיס החבר
const base = (u: Awaited<ReturnType<typeof loadUser>>, m?: MemberContact | null) => ({
  id: u.id, name: u.name, active: u.active, phone: u.phone ?? m?.phone ?? null, email: u.email ?? m?.email ?? null,
  roles: rolesOf(u).map((r) => ({ key: r, label: ROLE_LABEL[r] })), memberId: u.staffMemberId, jobTitle: u.jobTitle, systemAccess: u.systemAccess,
});

/** חבר שאפשר להגדיר כאיש צוות: לא מורחק, לא על תנאי, פעיל, ולא מקושר לאיש צוות אחר */
async function eligibleMember(memberId: number, staffId?: number): Promise<MemberContact> {
  const fail = (message: string) => new AppError(409, 'MEMBER_NOT_ELIGIBLE', message, { fields: { memberId: message } });
  const m = await prisma.member.findUnique({ where: { id: memberId }, select: { ...memberContact, status: true, hiddenAt: true } });
  if (!m || m.hiddenAt) throw new AppError(400, 'VALIDATION', 'החבר לא נמצא', { fields: { memberId: 'החבר לא נמצא' } });
  if (m.status.startsWith('REMOVED')) throw fail('חבר מורחק לא יכול להיות איש צוות');
  if (m.status === 'INACTIVE') throw fail('חבר לא פעיל לא יכול להיות איש צוות');
  await assertNotOnProbation(prisma, m.id).catch(() => { throw fail('חבר בתקופת ניסיון (על תנאי) לא יכול להיות איש צוות'); });
  if (await prisma.appUser.findFirst({ where: { staffMemberId: memberId, ...(staffId ? { id: { not: staffId } } : {}) } })) throw new AppError(409, 'DUPLICATE', 'החבר כבר מקושר לאיש צוות אחר');
  return m;
}

export async function createStaff(input: z.infer<typeof staffCreateSchema>) {
  const member = input.memberId ? await eligibleMember(input.memberId) : null;
  const name = member ? `${member.firstName} ${member.lastName}`.trim() : input.name ?? '';
  const invalid = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });
  if (name.length < 2) throw invalid('name', 'יש להזין שם');
  if (await prisma.appUser.findUnique({ where: { name } })) throw new AppError(409, 'USER_EXISTS', 'כבר קיים איש צוות בשם הזה');
  const phone = member ? null : input.phone ? normalizePhone(input.phone) ?? input.phone : null;
  const email = member ? member.email?.trim().toLowerCase() || null : input.email;
  const link = { staffMemberId: member?.id ?? null, jobTitle: input.jobTitle ?? null };

  if (!input.systemAccess) {
    // המייל ייחודי ומשמש לכניסה, ולמי שאין גישה נשמר רק אם הוא פנוי
    const free = email && !member && !(await prisma.appUser.findUnique({ where: { email } }));
    if (email && !member && !free) throw invalid('email', 'המייל כבר שייך לאיש צוות אחר');
    const u = await prisma.appUser.create({ data: { name, role: 'NONE', systemAccess: false, phone, email: free ? email : null, ...link } });
    return { ...(await staffCard(u.id)), activationLink: null };
  }

  if (!input.role) throw invalid('role', 'יש לבחור תפקיד');
  if (isReal() && !isTest()) {
    if (!email) throw invalid('email', member ? 'לחבר אין מייל בכרטיס, ובלי מייל אי אפשר לתת גישה למערכת' : 'יש להזין מייל');
    const data = accounts.createUserSchema.parse({ name, email, phone, role: input.role, extraRoles: input.extraRoles });
    const { user, activationLink } = await accounts.createAccount(data, currentUser());
    await prisma.appUser.update({ where: { id: user.id }, data: link });
    return { ...(await staffCard(user.id)), activationLink };
  }
  const free = email && !(await prisma.appUser.findUnique({ where: { email } }));
  if (email && !member && !free) throw invalid('email', 'המייל כבר שייך לאיש צוות אחר');
  const user = await demoUsers.quickCreate(demoUsers.quickCreateSchema.parse({ name, role: input.role as Role, extraRoles: input.extraRoles }));
  await prisma.appUser.update({ where: { id: user.id }, data: { ...link, phone, email: free ? email : null } });
  return { ...(await staffCard(user.id)), activationLink: null };
}

async function loadUser(id: number) {
  const u = await prisma.appUser.findUnique({ where: { id }, include: withRoles });
  if (!u) throw notFound('איש הצוות');
  return u;
}

export async function listStaff() {
  const users = await prisma.appUser.findMany({ include: withRoles, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  const members = await prisma.member.findMany({ where: { id: { in: users.flatMap((u) => u.staffMemberId ?? []) } }, select: memberContact });
  const byId = new Map(members.map((m) => [m.id, m]));
  return users.map((u) => base(u, byId.get(u.staffMemberId ?? 0)));
}

export async function staffCard(id: number) {
  const u = await loadUser(id);
  const [files, member, orders] = await Promise.all([
    prisma.fileAsset.findMany({ where: { staffId: id }, orderBy: { id: 'desc' } }),
    u.staffMemberId ? prisma.member.findUnique({ where: { id: u.staffMemberId }, select: memberContact }) : null,
    prisma.expenseOrder.findMany({ where: { ordererId: id }, orderBy: { id: 'desc' }, take: 200, include: { lines: true } }),
  ]);
  const total = (o: (typeof orders)[number]) => o.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const row = (o: (typeof orders)[number]) => ({ id: o.id, kind: o.kind, status: o.status, details: o.details, createdAt: o.createdAt.toISOString(), amount: total(o) });
  return {
    ...base(u, member), notes: u.staffNotes,
    member: member ? { id: member.id, name: `${member.firstName} ${member.lastName}` } : null,
    files: files.map(fileDto),
    ordersPlaced: orders.filter((o) => o.kind !== 'REIMBURSEMENT').map(row),
    refunds: orders.filter((o) => o.kind === 'REIMBURSEMENT').map(row),
  };
}

export async function updateStaff(id: number, input: z.infer<typeof staffUpdateSchema>) {
  const current = await loadUser(id);
  // הקישור לכרטיס חבר נקבע פעם אחת ולא משתנה
  if (current.staffMemberId && input.memberId !== undefined && input.memberId !== current.staffMemberId) throw new AppError(409, 'MEMBER_LINK_LOCKED', 'אי אפשר לשנות או לנתק את הקישור לכרטיס החבר');
  if (input.memberId && input.memberId !== current.staffMemberId) await eligibleMember(input.memberId, id);
  await prisma.appUser.update({
    where: { id },
    data: {
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.notes !== undefined ? { staffNotes: input.notes } : {}),
      ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
      ...(input.memberId !== undefined ? { staffMemberId: input.memberId ?? null } : {}),
    },
  });
  return staffCard(id);
}

export async function addStaffFile(id: number, data: unknown, name: string) {
  await loadUser(id);
  await saveFile({ data, name, category: 'STAFF_CERTIFICATE', staffId: id, uploadedBy: currentActorName() });
  return staffCard(id);
}

export async function readStaffFile(id: number, fileId: number) {
  const f = await prisma.fileAsset.findFirst({ where: { id: fileId, staffId: id } });
  if (!f) throw notFound('הקובץ');
  return readFile(fileId);
}
