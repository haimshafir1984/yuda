/**
 * כל מטפל שייך לכרטיס ספק. כאן משלימים כרטיסים למטפלים שאין להם (מטפלים שנוצרו לפני אזור הספקים,
 * או דרך נתיב המטפלים של השפ"ח). כרטיס כזה מסומן "חסר חוזה חתום" עד שמעלים אותו.
 * בטוח להרצה חוזרת: נוגע רק במטפלים בלי כרטיס.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';

const SMAT_VENDOR = 'סמט';

export async function linkTherapistToVendor(therapistId: number, db: Prisma.TransactionClient) {
  const t = await db.therapist.findUniqueOrThrow({ where: { id: therapistId } });
  if (t.vendorId !== null) return t.vendorId;
  const existing = t.type === 'SMAT' ? await db.vendor.findFirst({ where: { kind: 'MULTI_THERAPIST', name: SMAT_VENDOR } }) : null;
  const vendorId = existing?.id ?? (await db.vendor.create({ data: t.type === 'SMAT' ? { name: SMAT_VENDOR, kind: 'MULTI_THERAPIST' } : { name: t.fullName, kind: 'THERAPIST' } })).id;
  await db.therapist.update({ where: { id: t.id }, data: { vendorId } });
  return vendorId;
}

export async function ensureTherapistVendors() {
  const orphans = await prisma.therapist.findMany({ where: { vendorId: null }, select: { id: true }, orderBy: { id: 'asc' } });
  for (const t of orphans) await prisma.$transaction((tx) => linkTherapistToVendor(t.id, tx));
  return orphans.length;
}
