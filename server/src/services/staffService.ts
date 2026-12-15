/**
 * כרטיס איש צוות: סטטוס, פרטי קשר, תפקידים, תעודות והכשרות, הערות, קישור לכרטיס חבר, והזמנות והחזרים.
 * הסטטוס והתפקידים נערכים במסך המשתמשים בהגדרות. שורות שכר ובונוסים לא נבנו (שאלה לאפיון).
 */
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, readFile, saveFile } from '../files/fileStore';
import { ROLE_LABEL } from '../auth/permissions';
import { rolesOf, withRoles } from '../auth/roles';

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
export const staffUpdateSchema = z.object({ phone: text(30), notes: text(4000), memberId: z.number().int().positive().nullish() });

const base = (u: Awaited<ReturnType<typeof loadUser>>) => ({
  id: u.id, name: u.name, active: u.active, phone: u.phone, email: u.email,
  roles: rolesOf(u).map((r) => ({ key: r, label: ROLE_LABEL[r] })), memberId: u.staffMemberId,
});

async function loadUser(id: number) {
  const u = await prisma.appUser.findUnique({ where: { id }, include: withRoles });
  if (!u) throw notFound('איש הצוות');
  return u;
}

export async function listStaff() {
  const users = await prisma.appUser.findMany({ include: withRoles, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  return users.map(base);
}

export async function staffCard(id: number) {
  const u = await loadUser(id);
  const [files, member, orders] = await Promise.all([
    prisma.fileAsset.findMany({ where: { staffId: id }, orderBy: { id: 'desc' } }),
    u.staffMemberId ? prisma.member.findUnique({ where: { id: u.staffMemberId }, select: { id: true, firstName: true, lastName: true } }) : null,
    prisma.expenseOrder.findMany({ where: { ordererId: id }, orderBy: { id: 'desc' }, take: 200, include: { lines: true } }),
  ]);
  const total = (o: (typeof orders)[number]) => o.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const row = (o: (typeof orders)[number]) => ({ id: o.id, kind: o.kind, status: o.status, details: o.details, createdAt: o.createdAt.toISOString(), amount: total(o) });
  return {
    ...base(u), notes: u.staffNotes,
    member: member ? { id: member.id, name: `${member.firstName} ${member.lastName}` } : null,
    files: files.map(fileDto),
    ordersPlaced: orders.filter((o) => o.kind !== 'REIMBURSEMENT').map(row),
    refunds: orders.filter((o) => o.kind === 'REIMBURSEMENT').map(row),
  };
}

export async function updateStaff(id: number, input: z.infer<typeof staffUpdateSchema>) {
  await loadUser(id);
  if (input.memberId) {
    if (!(await prisma.member.findUnique({ where: { id: input.memberId } }))) throw new AppError(400, 'VALIDATION', 'החבר לא נמצא', { fields: { memberId: 'החבר לא נמצא' } });
    const taken = await prisma.appUser.findFirst({ where: { staffMemberId: input.memberId, id: { not: id } } });
    if (taken) throw new AppError(409, 'DUPLICATE', 'החבר כבר מקושר לאיש צוות אחר');
  }
  await prisma.appUser.update({
    where: { id },
    data: {
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.notes !== undefined ? { staffNotes: input.notes } : {}),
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
