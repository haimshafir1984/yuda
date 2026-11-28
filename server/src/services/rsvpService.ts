/** אישור וביטול השתתפות מקישור התזכורת, ודוח התזכורות והאישורים של פעילות */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly, toDateOnly } from '../lib/dates';
import { rescheduleWorkshop } from '../messaging/workshopMessages';
import { cancelRegistration } from './registrationService';
import { timePattern, workshopSettings } from './workshopSettings';

const include = { member: { select: { firstName: true } }, confirmations: true, workshop: { include: { sessions: { orderBy: { date: 'asc' as const } } } } };

async function load(token: string) {
  const reg = await prisma.registration.findUnique({ where: { token }, include });
  if (!reg) throw notFound('ההרשמה');
  return reg;
}

function stateOf(reg: Awaited<ReturnType<typeof load>>) {
  const next = reg.workshop.sessions.find((s) => toDateOnly(s.date)! >= todayDateOnly()) ?? null;
  const state = reg.status !== 'ACTIVE' ? 'CANCELLED' : ['CANCELLED', 'FINISHED'].includes(reg.workshop.status) || !next ? 'OVER' : 'ACTIVE';
  return { next, state: state as 'ACTIVE' | 'CANCELLED' | 'OVER' };
}

export async function rsvpInfo(token: string) {
  const reg = await load(token);
  const { next, state } = stateOf(reg);
  return {
    firstName: reg.member.firstName,
    name: reg.workshop.name,
    date: next ? toDateOnly(next.date) : null,
    startTime: next?.startTime ?? reg.workshop.startTime,
    isPaid: reg.workshop.isPaid,
    multi: reg.workshop.sessions.length > 1,
    state,
    confirmed: !!next && reg.confirmations.some((c) => c.sessionId === next.id),
  };
}

const requireActive = (state: string) => {
  if (state !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', state === 'CANCELLED' ? 'ההרשמה כבר בוטלה' : 'הפעילות כבר הסתיימה');
};

export async function rsvpConfirm(token: string) {
  const reg = await load(token);
  const { next, state } = stateOf(reg);
  requireActive(state);
  const key = { registrationId: reg.id, sessionId: next!.id };
  await prisma.attendanceConfirmation.upsert({ where: { registrationId_sessionId: key }, create: key, update: {} });
  return rsvpInfo(token);
}

export const CANCEL_REASON = 'בוטל על ידי החבר דרך קישור התזכורת';

/** לפי האפיון, ביטול מקישור התזכורת מסיר את החבר מרשימת המשתתפים */
export async function rsvpCancel(token: string) {
  const reg = await load(token);
  requireActive(stateOf(reg).state);
  await cancelRegistration(reg.id, CANCEL_REASON);
  return { ok: true, message: (await workshopSettings()).cancelledMessage };
}

// ---------- הגדרות ודוח לכל פעילות ----------

const optTime = z.string().regex(timePattern, 'שעה לא תקינה').nullish().or(z.literal('').transform(() => null));
const optText = z.string().trim().max(1000).nullish().transform((v) => v || null);
export const reminderSettingsSchema = z.object({
  morningReminderTime: optTime,
  morningReminderText: optText,
  dayBeforeReminder: z.boolean(),
  dayBeforeTime: optTime,
  dayBeforeText: optText,
});

export async function reminderReport(workshopId: number) {
  const w = await prisma.workshop.findUnique({ where: { id: workshopId }, include: { sessions: { orderBy: { date: 'asc' } } } });
  if (!w) throw notFound('הפעילות');
  const regs = await prisma.registration.findMany({ where: { workshopId }, include: { member: true, confirmations: true }, orderBy: { registeredAt: 'asc' } });
  const messages = await prisma.outboxMessage.findMany({
    where: { relatedType: 'REGISTRATION', relatedId: { in: regs.map((r) => r.id) }, templateKey: { in: ['workshop.reminder', 'workshop.reminder.morning'] } },
    orderBy: { createdAt: 'desc' },
  });
  return {
    recommendedOnly: w.registrationMode === 'RECOMMENDED',
    defaultTime: (await workshopSettings()).reminderTime,
    settings: {
      morningReminderTime: w.morningReminderTime, morningReminderText: w.morningReminderText,
      dayBeforeReminder: w.dayBeforeReminder, dayBeforeTime: w.dayBeforeTime, dayBeforeText: w.dayBeforeText,
    },
    sessions: w.sessions.map((s) => ({ id: s.id, date: toDateOnly(s.date)! })),
    rows: regs
      .filter((r) => r.status === 'ACTIVE' || r.cancelReason === CANCEL_REASON)
      .map((r) => {
        const mine = messages.filter((m) => m.relatedId === r.id);
        return {
          registrationId: r.id,
          memberId: r.memberId,
          memberName: `${r.member.firstName} ${r.member.lastName}`,
          cancelledByReminder: r.status !== 'ACTIVE',
          confirmedSessionIds: r.confirmations.map((c) => c.sessionId),
          sent: mine.filter((m) => m.status === 'SENT').length,
          failed: mine.filter((m) => m.status !== 'SENT').length,
        };
      }),
  };
}

export async function updateReminderSettings(workshopId: number, input: z.infer<typeof reminderSettingsSchema>) {
  if (!(await prisma.workshop.findUnique({ where: { id: workshopId }, select: { id: true } }))) throw notFound('הפעילות');
  await prisma.workshop.update({
    where: { id: workshopId },
    data: {
      morningReminderTime: input.morningReminderTime ?? null, morningReminderText: input.morningReminderText,
      dayBeforeReminder: input.dayBeforeReminder, dayBeforeTime: input.dayBeforeTime ?? null, dayBeforeText: input.dayBeforeText,
    },
  });
  await rescheduleWorkshop(workshopId);
  return reminderReport(workshopId);
}
