/**
 * "יצירת קשר": פניות מהטופס שבאתר. לפי האפיון נשמרים תאריך, פרטים וסטטוס (חדש, בטיפול, טופל).
 * התראה: מונה בתפריט למי שרואה את הפניות. מי מטפל, הודעה במייל ותזכורות עוד לא הוגדרו באפיון, ולכן לא נבנו.
 */
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { notFound } from '../errors';
import { normalizePhone } from '../lib/phone';

const optional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const contactSchema = z
  .object({
    name: z.string({ required_error: 'שם הוא שדה חובה' }).trim().min(1, 'שם הוא שדה חובה').max(120),
    phone: optional(30),
    email: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email('כתובת מייל לא תקינה').max(120).nullish()).transform((v) => v || null),
    message: z.string({ required_error: 'יש לכתוב הודעה' }).trim().min(1, 'יש לכתוב הודעה').max(3000),
    consent: z.literal(true, { errorMap: () => ({ message: 'יש לאשר את שליחת הפרטים' }) }),
    /** שדה פיתיון נגד בוטים: אדם אמיתי לא ימלא אותו */
    website: z.string().max(200).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.phone && !v.email) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'יש להשאיר טלפון או מייל' });
    else if (v.phone && normalizePhone(v.phone).length < 9) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'מספר טלפון לא תקין' });
  });

export const contactStatusSchema = z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'HANDLED_EMAIL', 'HANDLED_PHONE'], { errorMap: () => ({ message: 'סטטוס לא תקין' }) }) });

export async function submitContact(input: z.infer<typeof contactSchema>) {
  if (input.website) return;
  const data = { name: input.name, phone: input.phone, email: input.email, message: input.message };
  // הגנה מפני לחיצה כפולה
  if (await prisma.contactMessage.findFirst({ where: { ...data, createdAt: { gte: new Date(Date.now() - 10_000) } } })) return;
  await prisma.contactMessage.create({ data });
}

/** למונה ליד "יצירת קשר" בתפריט: בלי פרטים אישיים */
export const countNewContacts = async () => ({ count: await prisma.contactMessage.count({ where: { status: 'NEW' } }) });

export async function listContacts() {
  const rows = await prisma.contactMessage.findMany({ orderBy: { id: 'desc' } });
  return rows.map((r) => ({
    id: r.id, name: r.name, phone: r.phone, email: r.email, message: r.message, status: r.status, handledBy: r.handledBy, createdAt: r.createdAt.toISOString(),
  }));
}

export async function setContactStatus(id: number, status: string) {
  const { count } = await prisma.contactMessage.updateMany({ where: { id }, data: { status, handledBy: status === 'NEW' ? null : currentActorName() } });
  if (!count) throw notFound('הפנייה');
  return listContacts();
}
