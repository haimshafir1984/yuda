import crypto from 'crypto';
import { isReal } from '../auth/config';
import { prisma } from '../db';
import { workshopSettings } from '../services/workshopSettings';
import { sendToMember } from './messageService';
import { cancelJob, registerJobHandler, scheduleJob } from './scheduler';

/**
 * לפי האפיון: תזכורת בבוקר של כל מפגש (ברירת מחדל 08:00) נשלחת תמיד; תזכורת יום לפני רק בפעילות שהוגדרה כך.
 * שעה ונוסח אפשר לשנות לכל פעילות. באירוע "לא חובה להירשם אבל מומלץ" לא נשלחות תזכורות.
 * כל הודעה כוללת קישור אישי לאישור או לביטול ההשתתפות.
 */
const keyPrefix = (registrationId: number) => `reminder:registration:${registrationId}:`;
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;

/** שעה מקומית של השרת, ביום המפגש או לפניו */
const reminderAt = (date: Date, daysBefore: number, time: string) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - daysBefore, h, m);
};

async function context(registrationId: number) {
  return prisma.registration.findUnique({
    where: { id: registrationId },
    include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } },
  });
}

/** הקישור האישי של ההרשמה. הטוקן אקראי, כדי שטלפון לא יופיע בכתובת */
export async function rsvpLink(registrationId: number) {
  const reg = await prisma.registration.findUniqueOrThrow({ where: { id: registrationId }, select: { token: true } });
  let token = reg.token;
  if (!token) {
    token = crypto.randomBytes(18).toString('base64url');
    await prisma.registration.update({ where: { id: registrationId }, data: { token } });
  }
  return `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/rsvp/${token}`;
}

const varsOf = (workshopName: string, link: string, s?: { date: Date; startTime: string | null }) => ({
  פעילות: workshopName,
  תאריך: s ? fmtDate(s.date) : 'יימסר בהמשך',
  שעה: s?.startTime ?? '',
  'קישור ביטול': link,
  'קישור אישור': link,
});

/** תזמון (מחדש) של התזכורות להרשמה. משימות שממתינות או בוטלו נמחקות; מה שכבר נשלח לא נשלח שוב */
export async function scheduleReminders(registrationId: number) {
  await prisma.scheduledJob.deleteMany({ where: { dedupeKey: { startsWith: keyPrefix(registrationId) }, status: { in: ['PENDING', 'CANCELLED'] } } });
  const reg = await context(registrationId);
  if (!reg || reg.status !== 'ACTIVE' || reg.approval === 'PENDING') return;
  const w = reg.workshop;
  if (w.registrationMode === 'RECOMMENDED') return;
  const { reminderTime: fallback, dayBeforeReminderTime: fallbackDayBefore } = await workshopSettings();
  const now = new Date();
  // תזכורת שכבר נשלחה לא נשלחת שוב, אלא אם המפגש עבר ליום אחר
  const plan = async (key: string, runAt: Date, payload: object) => {
    const old = await prisma.scheduledJob.findUnique({ where: { dedupeKey: key } });
    if (old && old.status !== 'PENDING' && old.runAt.toDateString() !== runAt.toDateString()) await prisma.scheduledJob.delete({ where: { id: old.id } });
    await scheduleJob('workshop.reminder', runAt, payload, key);
  };
  for (const s of w.sessions) {
    const morning = reminderAt(s.date, 0, w.morningReminderTime ?? fallback);
    if (morning > now) await plan(`${keyPrefix(registrationId)}${s.id}:morning`, morning, { registrationId, sessionId: s.id, dayBefore: false });
    const before = reminderAt(s.date, 1, w.dayBeforeTime ?? fallbackDayBefore);
    if (w.dayBeforeReminder && before > now) await plan(`${keyPrefix(registrationId)}${s.id}:before`, before, { registrationId, sessionId: s.id, dayBefore: true });
  }
}

/** ביטול התזכורות הממתינות של הרשמה, בלי להודיע לחבר */
export async function cancelReminders(registrationId: number) {
  const jobs = await prisma.scheduledJob.findMany({ where: { status: 'PENDING', dedupeKey: { startsWith: keyPrefix(registrationId) } } });
  for (const j of jobs) await cancelJob(j.dedupeKey!);
}

/** אחרי שינוי בהגדרות התזכורת של פעילות */
export async function rescheduleWorkshop(workshopId: number) {
  const regs = await prisma.registration.findMany({ where: { workshopId, status: 'ACTIVE' }, select: { id: true } });
  for (const r of regs) await scheduleReminders(r.id);
}

/** אישור הרשמה מיידי ותזמון תזכורות. כשל בהודעות לא מפיל את ההרשמה */
export async function afterRegistration(registrationId: number) {
  try {
    const reg = await context(registrationId);
    if (!reg) return;
    const w = reg.workshop;
    const now = new Date();
    const upcoming = w.sessions.find((s) => reminderAt(s.date, 0, '23:59') > now) ?? w.sessions[0];
    const link = await rsvpLink(registrationId);
    await sendToMember({
      memberId: reg.memberId, templateKey: 'registration.confirmed', vars: varsOf(w.name, link, upcoming),
      // דף "האירועים שלי" פתוח רק בהדגמה, ולכן הקישור אליו נוסף רק שם
      appendLine: `לביטול השתתפות: ${link}${isReal() ? '' : `\nכל האירועים שלי: ${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/my-events`}`,
      related: { type: 'REGISTRATION', id: registrationId },
    });
    await scheduleReminders(registrationId);
  } catch {
    /* ההרשמה כבר נשמרה. הכשל נראה בתיבת היוצאות או במשימות */
  }
}

export async function afterCancellation(registrationId: number) {
  try {
    await cancelReminders(registrationId);
    const reg = await context(registrationId);
    if (!reg) return;
    await sendToMember({ memberId: reg.memberId, templateKey: 'registration.cancelled', vars: varsOf(reg.workshop.name, '', reg.workshop.sessions[0]), related: { type: 'REGISTRATION', id: registrationId } });
  } catch {
    /* ראו הערה למעלה */
  }
}

registerJobHandler('workshop.reminder', async (p: { registrationId: number; sessionId?: number; dayBefore?: boolean }) => {
  const reg = await context(p.registrationId);
  if (!reg || reg.status !== 'ACTIVE') return; // בוטלה בינתיים
  if (reg.workshop.status === 'CANCELLED' || reg.workshop.status === 'FINISHED') return;
  const session = reg.workshop.sessions.find((s) => s.id === p.sessionId) ?? reg.workshop.sessions[0];
  const link = await rsvpLink(reg.id);
  await sendToMember({
    memberId: reg.memberId,
    templateKey: p.dayBefore ? 'workshop.reminder' : 'workshop.reminder.morning',
    bodyOverride: (p.dayBefore ? reg.workshop.dayBeforeText : reg.workshop.morningReminderText) ?? undefined,
    appendLine: `לאישור או ביטול השתתפות: ${link}`,
    vars: varsOf(reg.workshop.name, link, session),
    related: { type: 'REGISTRATION', id: p.registrationId },
  });
});
