/**
 * סימון נוכחות במפגש של סדרת צא ולמד: סימון בודד (במסך הצוות ובקישור לנייד), ושליחת קישור אישי לנייד.
 * אותו עיקרון כמו בסדנאות: הקישור הוא סוד, מוצגים שמות בלבד, הסימון מיום המפגש, והקישור פג יומיים אחרי המפגש.
 * בסדרה יש "נכח" ועוד שני סימונים: "הגיע בזמן" ו"חזר מההפסקה בזמן".
 */
import crypto from 'crypto';
import { z } from 'zod';
import { currentActorName, currentUser } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { addDays, todayDateOnly } from '../lib/dates';
import { sendToContact } from '../messaging/messageService';
import { seriesDetail } from './studyService';

const linkOf = (token: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/study-attendance/${token}`;

export const markOneSchema = z.object({
  registrationId: z.number().int().positive(),
  present: z.boolean(),
  onTime: z.boolean().optional(),
  backOnTime: z.boolean().optional(),
});
export const sendLinkSchema = z.object({ email: z.string().trim().email('כתובת מייל לא תקינה').max(200).optional() });

async function loadSession(sessionId: number) {
  const s = await prisma.studySeriesSession.findUnique({ where: { id: sessionId }, include: { series: true } });
  if (!s) throw notFound('המפגש');
  return s;
}

/** סימון משתתף אחד: נכח או לא, והסימונים "בזמן" ו"חזר בזמן" (רק למי שנכח). מפגש שסומן בו מישהו נחשב שהתקיים */
async function setOne(sessionId: number, input: z.infer<typeof markOneSchema>) {
  const s = await loadSession(sessionId);
  if (s.date > todayDateOnly()) throw new AppError(409, 'FUTURE', 'אי אפשר לסמן נוכחות במפגש שטרם התקיים');
  const reg = await prisma.studySeriesRegistration.findUnique({ where: { id: input.registrationId } });
  if (!reg || reg.seriesId !== s.seriesId || reg.status !== 'APPROVED') throw new AppError(400, 'VALIDATION', 'אפשר לסמן נוכחות רק למשתתפים מאושרים');
  const key = { sessionId_registrationId: { sessionId, registrationId: input.registrationId } };
  if (!input.present) {
    await prisma.studySeriesAttendance.deleteMany({ where: { sessionId, registrationId: input.registrationId } });
  } else {
    const old = await prisma.studySeriesAttendance.findUnique({ where: key });
    const data = { onTime: input.onTime ?? old?.onTime ?? false, backOnTime: input.backOnTime ?? old?.backOnTime ?? false };
    await prisma.studySeriesAttendance.upsert({ where: key, create: { sessionId, registrationId: input.registrationId, ...data }, update: data });
    if (!s.held) await prisma.studySeriesSession.update({ where: { id: sessionId }, data: { held: true } });
  }
  return s;
}

export async function markOne(sessionId: number, input: z.infer<typeof markOneSchema>) {
  const s = await setOne(sessionId, input);
  return seriesDetail(s.seriesId);
}

export async function sendAttendanceLink(sessionId: number, input: z.infer<typeof sendLinkSchema>) {
  const s = await loadSession(sessionId);
  const user = currentUser();
  const own = user && !user.synthetic ? (await prisma.appUser.findUnique({ where: { id: user.id }, select: { email: true } }))?.email : null;
  const to = input.email ?? own;
  if (!to) throw new AppError(400, 'NO_EMAIL', 'אין מייל מוגדר למשתמש. יש להזין כתובת מייל', { fields: { email: 'חסר מייל' } });
  const expires = new Date(`${addDays(s.date, 3)}T00:00:00.000Z`);
  if (addDays(s.date, 3) < todayDateOnly()) throw new AppError(409, 'SESSION_OVER', 'המפגש היה מזמן, ולא ניתן לסמן בו נוכחות בקישור');
  const token = crypto.randomBytes(18).toString('base64url');
  await prisma.studyAttendanceLink.create({ data: { sessionId, token, sentTo: to, createdBy: currentActorName(), expiresAt: expires } });
  const number = (await prisma.studySeriesSession.count({ where: { seriesId: s.seriesId, OR: [{ date: { lt: s.date } }, { date: s.date, id: { lt: s.id } }] } })) + 1;
  const sent = await sendToContact(
    { name: currentActorName() ?? '', email: to, phone: null }, 'attendance.link',
    { סדנה: s.series.name, מפגש: number, תאריך: s.date.split('-').reverse().join('/'), קישור: linkOf(token) },
    { type: 'STUDY_ATTENDANCE_LINK', id: sessionId },
  );
  if (!sent) throw new AppError(409, 'TEMPLATE_OFF', 'תבנית ההודעה "קישור לסימון נוכחות" כבויה בהגדרות');
  return { sentTo: to };
}

// ---------- הדף הציבורי ----------

async function byToken(token: string) {
  const link = await prisma.studyAttendanceLink.findUnique({ where: { token } });
  if (!link) throw notFound('הקישור');
  if (link.expiresAt.getTime() < Date.now()) throw new AppError(410, 'LINK_EXPIRED', 'הקישור פג תוקף. אפשר לבקש קישור חדש מהמערכת');
  return link;
}

async function view(sessionId: number) {
  const s = await prisma.studySeriesSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { series: { include: { registrations: { where: { status: 'APPROVED' }, include: { member: true }, orderBy: { id: 'asc' } } } }, attendance: true },
  });
  const number = (await prisma.studySeriesSession.count({ where: { seriesId: s.seriesId, OR: [{ date: { lt: s.date } }, { date: s.date, id: { lt: s.id } }] } })) + 1;
  const rows = s.series.registrations.map((r) => {
    const a = s.attendance.find((x) => x.registrationId === r.id);
    return { registrationId: r.id, name: `${r.member.firstName} ${r.member.lastName}`.trim(), present: !!a, onTime: !!a?.onTime, backOnTime: !!a?.backOnTime };
  });
  return {
    seriesName: s.series.name, sessionNumber: number, date: s.date, startTime: s.startTime, endTime: s.endTime, started: s.date <= todayDateOnly(),
    summary: { registered: rows.length, present: rows.filter((r) => r.present).length },
    rows,
  };
}

export async function linkInfo(token: string) {
  return view((await byToken(token)).sessionId);
}

export async function markViaLink(token: string, input: z.infer<typeof markOneSchema>) {
  const link = await byToken(token);
  await setOne(link.sessionId, input);
  return view(link.sessionId);
}
