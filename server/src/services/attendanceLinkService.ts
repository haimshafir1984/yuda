/**
 * קישור אישי לסימון נוכחות במפגש, מהנייד ובלי מעטפת המערכת (בקשת המאפיינת).
 * איש הצוות מבקש קישור, והוא נשלח למייל שלו או למייל אחר. הקישור הוא סוד: מי שמחזיק בו מסמן נוכחות רק במפגש הזה.
 * מוצגים שמות בלבד (בלי טלפונים), הסימון אפשר רק מיום המפגש, והקישור פג יומיים אחרי המפגש.
 */
import crypto from 'crypto';
import { z } from 'zod';
import { currentActorName, currentUser } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToContact } from '../messaging/messageService';
import { getSessionAttendance, markRemainingAbsent, setAttendance } from './registrationService';

const DAY = 86_400_000;
const linkOf = (token: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/attendance/${token}`;

export const sendLinkSchema = z.object({ email: z.string().trim().email('כתובת מייל לא תקינה').max(200).optional() });

export async function sendAttendanceLink(sessionId: number, input: z.infer<typeof sendLinkSchema>) {
  const session = await prisma.workshopSession.findUnique({ where: { id: sessionId }, include: { workshop: true } });
  if (!session) throw notFound('המפגש');
  const user = currentUser();
  const own = user && !user.synthetic ? (await prisma.appUser.findUnique({ where: { id: user.id }, select: { email: true } }))?.email : null;
  const to = input.email ?? own;
  if (!to) throw new AppError(400, 'NO_EMAIL', 'אין מייל מוגדר למשתמש. יש להזין כתובת מייל', { fields: { email: 'חסר מייל' } });
  if (toDateOnly(new Date(session.date.getTime() + 3 * DAY))! < todayDateOnly()) throw new AppError(409, 'SESSION_OVER', 'המפגש היה מזמן, ולא ניתן לסמן בו נוכחות בקישור');

  const token = crypto.randomBytes(18).toString('base64url');
  await prisma.attendanceLink.create({ data: { sessionId, token, sentTo: to, createdBy: currentActorName(), expiresAt: new Date(session.date.getTime() + 3 * DAY) } });
  const number = (await prisma.workshopSession.count({ where: { workshopId: session.workshopId, OR: [{ date: { lt: session.date } }, { date: session.date, id: { lt: session.id } }] } })) + 1;
  const sent = await sendToContact(
    { name: currentActorName() ?? '', email: to, phone: null }, 'attendance.link',
    { סדנה: session.workshop.name, מפגש: number, תאריך: toDateOnly(session.date)!.split('-').reverse().join('/'), קישור: linkOf(token) },
    { type: 'ATTENDANCE_LINK', id: sessionId },
  );
  if (!sent) throw new AppError(409, 'TEMPLATE_OFF', 'תבנית ההודעה "קישור לסימון נוכחות" כבויה בהגדרות');
  return { sentTo: to };
}

// ---------- הדף הציבורי ----------

async function byToken(token: string) {
  const link = await prisma.attendanceLink.findUnique({ where: { token }, include: { session: { include: { workshop: true } } } });
  if (!link) throw notFound('הקישור');
  if (link.expiresAt.getTime() < Date.now()) throw new AppError(410, 'LINK_EXPIRED', 'הקישור פג תוקף. אפשר לבקש קישור חדש מהמערכת');
  return link;
}

async function view(sessionId: number, workshopName: string) {
  const a = await getSessionAttendance(sessionId);
  return {
    workshopName, sessionNumber: a.session.number, date: a.session.date, startTime: a.session.startTime, endTime: a.session.endTime,
    started: a.session.date <= todayDateOnly(),
    summary: a.summary,
    rows: a.rows.map((r) => ({ registrationId: r.registrationId, name: r.memberName, status: r.status })),
  };
}

export async function attendanceLinkInfo(token: string) {
  const link = await byToken(token);
  return view(link.sessionId, link.session.workshop.name);
}

const notStarted = () => new AppError(409, 'SESSION_NOT_STARTED', 'אפשר לסמן נוכחות רק מיום המפגש');

export const markSchema = z.object({ registrationId: z.number().int(), status: z.enum(['PRESENT', 'ABSENT']).nullable() });

export async function markViaLink(token: string, input: z.infer<typeof markSchema>) {
  const link = await byToken(token);
  if (toDateOnly(link.session.date)! > todayDateOnly()) throw notStarted();
  await setAttendance(link.sessionId, input.registrationId, input.status);
  return view(link.sessionId, link.session.workshop.name);
}

export async function markRemainingViaLink(token: string) {
  const link = await byToken(token);
  if (toDateOnly(link.session.date)! > todayDateOnly()) throw notStarted();
  await markRemainingAbsent(link.sessionId);
  return view(link.sessionId, link.session.workshop.name);
}
