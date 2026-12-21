import { Router } from 'express';
import { z } from 'zod';
import { isTest, memberPhones } from '../auth/config';
import { prisma } from '../db';
import { AppError } from '../errors';
import { asyncHandler } from '../http';
import { toDateOnly } from '../lib/dates';
import { normalizePhone } from '../lib/phone';
import { myTreatments } from '../services/myTreatmentService';
import { SELF_CANCEL, cancelRegistration } from '../services/registrationService';
import { updateParticipant } from '../services/scholarshipService';
import { choose, memberArea, redeem, resend } from '../services/studyVoucherService';

/**
 * דף החבר "האירועים והסדנאות שאני רשום אליהם" (ציבורי, בלי כניסת צוות).
 * לפי מסמך הדרישות: צפייה בטלפון בלבד, וביטול דורש קוד חד-פעמי.
 * בהדגמה הקוד קבוע ומוצג על המסך. אין שליחת הודעות ואין אבטחה אמיתית.
 * במצב בדיקות הדף פתוח רק לטלפונים שהוגדרו בסביבה.
 */
export const DEMO_OTP = '123456';
export const meRouter = Router();

const phoneSchema = z.object({ phone: z.string({ required_error: 'יש להזין מספר טלפון' }).trim().min(1, 'יש להזין מספר טלפון') });

async function findMember(phone: string) {
  const normalized = normalizePhone(phone);
  if (normalized.length < 9) throw new AppError(400, 'VALIDATION', 'מספר טלפון לא תקין');
  if (isTest() && !memberPhones().includes(normalized)) throw new AppError(403, 'NOT_LISTED', 'בשלב הבדיקות הדף פתוח רק לטלפונים שהוגדרו מראש.');
  const members = await prisma.member.findMany({ where: { phoneNormalized: normalized } });
  if (members.length === 0) throw new AppError(404, 'NOT_A_MEMBER', 'הדף מיועד לחברי הארגון בלבד. לא נמצא חבר עם מספר הטלפון הזה.');
  if (members.length > 1) throw new AppError(409, 'BLOCKED', 'לא ניתן להציג את הפרטים דרך דף זה. אנא פנו למשרד הארגון.');
  return members[0];
}

async function myEvents(memberId: number) {
  const regs = await prisma.registration.findMany({
    where: { memberId, status: 'ACTIVE', workshop: { status: { notIn: ['FINISHED', 'CANCELLED'] } } },
    include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } },
    orderBy: { registeredAt: 'desc' },
  });
  return regs.map((r) => ({
    registrationId: r.id,
    workshopId: r.workshopId,
    name: r.workshop.name,
    kind: r.workshop.kind,
    startDate: toDateOnly(r.workshop.sessions[0]?.date),
    endDate: toDateOnly(r.workshop.sessions[r.workshop.sessions.length - 1]?.date),
    startTime: r.workshop.startTime,
    isPaid: r.workshop.isPaid,
  }));
}

/** תכניות המלגות שהחבר משתתף בהן ועדיין לא הסתיימו */
async function myPrograms(memberId: number) {
  const rows = await prisma.scholarshipParticipant.findMany({
    where: { memberId, status: 'ACTIVE', cycle: { status: { not: 'FINISHED' } } },
    include: { cycle: true },
    orderBy: { acceptedAt: 'desc' },
  });
  return rows.map((r) => ({ participantId: r.id, name: r.cycle.name, startDate: r.cycle.startDate, endDate: r.cycle.endDate }));
}

const myActivities = async (memberId: number) => ({ events: await myEvents(memberId), programs: await myPrograms(memberId), study: await memberArea(memberId) });

/** "הטיפול שלי": מידע טיפולי, ולכן דורש קוד חד-פעמי (לפי האפיון, בשונה מדף האירועים) */
meRouter.post(
  '/treatment',
  asyncHandler(async (req, res) => {
    const body = phoneSchema.extend({ code: z.string() }).parse(req.body);
    const m = await findMember(body.phone);
    if (body.code !== DEMO_OTP) throw new AppError(403, 'BAD_CODE', 'קוד האימות שגוי');
    res.json({ treatments: await myTreatments(m.id) });
  }),
);

/** המרת נקודות: שינוי, ולכן דורש קוד כמו ביטול השתתפות */
meRouter.post(
  '/voucher/choose',
  asyncHandler(async (req, res) => {
    const body = phoneSchema.extend({ voucherId: z.number().int(), code: z.string() }).parse(req.body);
    const m = await findMember(body.phone);
    if (body.code !== DEMO_OTP) throw new AppError(403, 'BAD_CODE', 'קוד האימות שגוי');
    await choose(m.id, body.voucherId);
    res.json(await myActivities(m.id));
  }),
);

// מימוש בקופה ושליחה חוזרת: לפי האפיון בלי סיסמה
for (const [path, action] of [['/voucher/redeem', redeem], ['/voucher/resend', resend]] as const) {
  meRouter.post(
    path,
    asyncHandler(async (req, res) => {
      const body = phoneSchema.extend({ issueId: z.number().int() }).parse(req.body);
      const m = await findMember(body.phone);
      await action(m.id, body.issueId);
      res.json(await myActivities(m.id));
    }),
  );
}

meRouter.post(
  '/lookup',
  asyncHandler(async (req, res) => {
    const m = await findMember(phoneSchema.parse(req.body).phone);
    res.json({ name: `${m.firstName} ${m.lastName}`, phone: m.phone, ...(await myActivities(m.id)), demoCode: DEMO_OTP });
  }),
);

// הפרטים הקיימים לא מוחזרים לדף: מי שיודע טלפון לא צריך לראות את המייל
meRouter.post(
  '/update',
  asyncHandler(async (req, res) => {
    const body = phoneSchema
      .extend({ code: z.string(), email: z.string().trim().email('כתובת מייל לא תקינה').max(120).optional().or(z.literal('')), preferredChannel: z.enum(['SMS', 'EMAIL']).optional() })
      .parse(req.body);
    const m = await findMember(body.phone);
    if (body.code !== DEMO_OTP) throw new AppError(403, 'BAD_CODE', 'קוד האימות שגוי');
    if (!body.email && !body.preferredChannel) throw new AppError(400, 'VALIDATION', 'לא נבחר מה לעדכן');
    if (body.preferredChannel === 'EMAIL' && !body.email && !m.email) throw new AppError(400, 'VALIDATION', 'כדי לקבל הודעות במייל יש להזין כתובת');
    await prisma.member.update({ where: { id: m.id }, data: { ...(body.email ? { email: body.email } : {}), ...(body.preferredChannel ? { preferredChannel: body.preferredChannel } : {}) } });
    res.json({ ok: true });
  }),
);

meRouter.post(
  '/cancel',
  asyncHandler(async (req, res) => {
    const body = phoneSchema.extend({ registrationId: z.number().int(), code: z.string() }).parse(req.body);
    const m = await findMember(body.phone);
    if (body.code !== DEMO_OTP) throw new AppError(403, 'BAD_CODE', 'קוד האימות שגוי');
    const reg = await prisma.registration.findUnique({ where: { id: body.registrationId } });
    if (!reg || reg.memberId !== m.id || reg.status !== 'ACTIVE') throw new AppError(404, 'NOT_FOUND', 'ההרשמה לא נמצאה');
    await cancelRegistration(reg.id, SELF_CANCEL.myEvents);
    res.json(await myActivities(m.id));
  }),
);

meRouter.post(
  '/leave-program',
  asyncHandler(async (req, res) => {
    const body = phoneSchema.extend({ participantId: z.number().int(), code: z.string() }).parse(req.body);
    const m = await findMember(body.phone);
    if (body.code !== DEMO_OTP) throw new AppError(403, 'BAD_CODE', 'קוד האימות שגוי');
    const p = await prisma.scholarshipParticipant.findUnique({ where: { id: body.participantId } });
    if (!p || p.memberId !== m.id || p.status !== 'ACTIVE') throw new AppError(404, 'NOT_FOUND', 'ההשתתפות לא נמצאה');
    await updateParticipant(p.id, { status: 'LEFT' });
    res.json(await myActivities(m.id));
  }),
);
