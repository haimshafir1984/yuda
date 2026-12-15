/**
 * אחסון קבצים: בדיסק, מחוץ לתיקיות שהאתר מגיש ומחוץ ל-Git. שם הקובץ בדיסק אקראי.
 * מתקבלים רק PDF, JPG ו-PNG, לפי תוכן הקובץ ולא לפי השם. בפריסה: UPLOADS_DIR על כונן שמגובה.
 * הצפנה במנוחה וסריקת וירוסים שייכות לתשתית (ראו docs/remaining-work.md).
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const TYPES = [
  { mime: 'application/pdf', ext: 'pdf', magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: 'image/png', ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/jpeg', ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
];

export const uploadsDir = () => process.env.UPLOADS_DIR || path.resolve(__dirname, '../../uploads');

/** שם לתצוגה בלבד: בלי נתיב ובלי תווי בקרה */
const cleanName = (name: string) => path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 150) || 'קובץ';

export interface SaveInput {
  data: unknown;
  name: string;
  category: 'INTAKE_WAIVER' | 'SIGNED_CONTRACT' | 'SOCIAL_REPORT' | 'PAYMENT_REQUEST' | 'VENDOR_CONTRACT' | 'THERAPIST_CV' | 'THERAPIST_CERTIFICATE' | 'EXPENSE_INVOICE' | 'REGISTRATION_ANSWER' | 'ACTIVITY_IMAGE' | 'STAFF_CERTIFICATE';
  answerWorkshopId?: number | null;
  answerMemberId?: number | null;
  expenseId?: number | null;
  vendorId?: number | null;
  therapistId?: number | null;
  staffId?: number | null;
  treatmentId?: number | null;
  intakeId?: number | null;
  requestId?: number | null;
  uploadedBy?: string | null;
}

export async function saveFile(input: SaveInput) {
  const data = input.data;
  if (!Buffer.isBuffer(data) || !data.length) throw new AppError(400, 'NO_FILE', 'לא התקבל קובץ');
  if (data.length > MAX_FILE_BYTES) throw new AppError(413, 'FILE_TOO_LARGE', 'הקובץ גדול מ-10MB');
  const type = TYPES.find((t) => t.magic.every((b, i) => data[i] === b));
  if (!type) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק PDF, JPG או PNG');
  const storedName = `${crypto.randomBytes(24).toString('hex')}.${type.ext}`;
  await fs.mkdir(uploadsDir(), { recursive: true });
  await fs.writeFile(path.join(uploadsDir(), storedName), data, { flag: 'wx' });
  const row = await prisma.fileAsset.create({
    data: {
      answerWorkshopId: input.answerWorkshopId ?? null, answerMemberId: input.answerMemberId ?? null,
      category: input.category, originalName: cleanName(input.name), mime: type.mime, size: data.length, storedName,
      treatmentId: input.treatmentId ?? null, intakeId: input.intakeId ?? null, requestId: input.requestId ?? null, vendorId: input.vendorId ?? null, expenseId: input.expenseId ?? null, therapistId: input.therapistId ?? null, staffId: input.staffId ?? null, uploadedBy: input.uploadedBy ?? null,
    },
  });
  return fileDto(row);
}

export const fileDto = (f: { id: number; category: string; originalName: string; size: number; createdAt: Date; uploadedBy: string | null }) => ({
  id: f.id, category: f.category, name: f.originalName, size: f.size, createdAt: f.createdAt.toISOString(), uploadedBy: f.uploadedBy,
});

export async function readFile(id: number) {
  const f = await prisma.fileAsset.findUnique({ where: { id } });
  if (!f) throw notFound('הקובץ');
  const content = await fs.readFile(path.join(uploadsDir(), f.storedName)).catch(() => { throw notFound('הקובץ'); });
  return { name: f.originalName, mime: f.mime, content };
}
