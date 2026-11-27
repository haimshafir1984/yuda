import { prisma } from '../db';
import { sendToMember } from './messageService';
import { cancelJob, registerJobHandler, scheduleJob } from './scheduler';

/**
 * לפי האפיון: תזכורת בבוקר של כל מפגש (08:00) נשלחת תמיד; תזכורת יום לפני רק בפעילות שהוגדרה כך.
 * באירוע "לא חובה להירשם אבל מומלץ" לא נשלחות תזכורות.
 */
const REMINDER_HOUR = 8;
const keyPrefix = (registrationId: number) => `reminder:registration:${registrationId}:`;
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;

/** 08:00 (שעה מקומית של השרת) ביום המפגש, או יום לפניו */
const reminderAt = (date: Date, daysBefore: number) => new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - daysBefore, REMINDER_HOUR, 0);

async function context(registrationId: number) {
  return prisma.registration.findUnique({
    where: { id: registrationId },
    include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } },
  });
}

const varsOf = (workshopName: string, s?: { date: Date; startTime: string | null }) => ({
  פעילות: workshopName,
  תאריך: s ? fmtDate(s.date) : 'יימסר בהמשך',
  שעה: s?.startTime ?? '',
  'קישור ביטול': `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/my-events`,
});

/** אישור הרשמה מיידי ותזמון תזכורות. כשל בהודעות לא מפיל את ההרשמה */
export async function afterRegistration(registrationId: number) {
  try {
    const reg = await context(registrationId);
    if (!reg) return;
    const w = reg.workshop;
    const now = new Date();
    const upcoming = w.sessions.find((s) => reminderAt(s.date, 0) > now) ?? w.sessions[0];
    await sendToMember({ memberId: reg.memberId, templateKey: 'registration.confirmed', vars: varsOf(w.name, upcoming), related: { type: 'REGISTRATION', id: registrationId } });
    if (w.registrationMode === 'RECOMMENDED') return;
    for (const s of w.sessions) {
      const morning = reminderAt(s.date, 0);
      if (morning > now) await scheduleJob('workshop.reminder', morning, { registrationId, sessionId: s.id, dayBefore: false }, `${keyPrefix(registrationId)}${s.id}:morning`);
      const before = reminderAt(s.date, 1);
      if (w.dayBeforeReminder && before > now) await scheduleJob('workshop.reminder', before, { registrationId, sessionId: s.id, dayBefore: true }, `${keyPrefix(registrationId)}${s.id}:before`);
    }
  } catch {
    /* ההרשמה כבר נשמרה. הכשל נראה בתיבת היוצאות או במשימות */
  }
}

export async function afterCancellation(registrationId: number) {
  try {
    const jobs = await prisma.scheduledJob.findMany({ where: { status: 'PENDING', dedupeKey: { startsWith: keyPrefix(registrationId) } } });
    for (const j of jobs) await cancelJob(j.dedupeKey!);
    const reg = await context(registrationId);
    if (!reg) return;
    await sendToMember({ memberId: reg.memberId, templateKey: 'registration.cancelled', vars: varsOf(reg.workshop.name, reg.workshop.sessions[0]), related: { type: 'REGISTRATION', id: registrationId } });
  } catch {
    /* ראו הערה למעלה */
  }
}

registerJobHandler('workshop.reminder', async (p: { registrationId: number; sessionId?: number; dayBefore?: boolean }) => {
  const reg = await context(p.registrationId);
  if (!reg || reg.status !== 'ACTIVE') return; // בוטלה בינתיים
  if (reg.workshop.status === 'CANCELLED' || reg.workshop.status === 'FINISHED') return;
  const session = reg.workshop.sessions.find((s) => s.id === p.sessionId) ?? reg.workshop.sessions[0];
  await sendToMember({
    memberId: reg.memberId,
    templateKey: p.dayBefore ? 'workshop.reminder' : 'workshop.reminder.morning',
    vars: varsOf(reg.workshop.name, session),
    related: { type: 'REGISTRATION', id: p.registrationId },
  });
});
