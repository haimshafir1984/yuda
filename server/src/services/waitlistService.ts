/**
 * רשימת המתנה: מופעלת ידנית, ורק אחרי שההרשמה נסגרה.
 * ההודעה האוטומטית לממתינים כשמתפנה מקום לא נבנתה: מספר הנמענים, הנוסח ואופן ההרשמה פתוחים באפיון.
 */
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { toDateOnly } from '../lib/dates';
import { AnswerInput, assertNotRestricted, registerMember, validateAnswers } from './registrationService';

const LIVE = ['PUBLISHED', 'ONGOING'];

export const waitlistOpen = (w: { waitlistEnabled: boolean; registrationOpen: boolean; status: string; isInternal?: boolean }) =>
  !w.isInternal && w.waitlistEnabled && !w.registrationOpen && LIVE.includes(w.status);

async function loadWorkshop(id: number) {
  const w = await prisma.workshop.findUnique({ where: { id }, include: { questions: { include: { options: true }, orderBy: { sortOrder: 'asc' } } } });
  if (!w) throw notFound('הפעילות');
  return w;
}

export async function getWaitlist(workshopId: number) {
  const w = await loadWorkshop(workshopId);
  const entries = await prisma.waitlistEntry.findMany({ where: { workshopId }, include: { member: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return {
    enabled: w.waitlistEnabled,
    canEnable: !w.registrationOpen && LIVE.includes(w.status),
    entries: entries.map((e, i) => ({ id: e.id, position: i + 1, memberId: e.memberId, memberName: `${e.member.firstName} ${e.member.lastName}`, phone: e.member.phone, since: toDateOnly(e.createdAt) })),
  };
}

export async function setWaitlist(workshopId: number, enabled: boolean) {
  const w = await loadWorkshop(workshopId);
  if (enabled && (w.registrationOpen || !LIVE.includes(w.status)))
    throw new AppError(409, 'WAITLIST_NOT_ALLOWED', 'אפשר להפעיל רשימת המתנה רק בפעילות מפורסמת שההרשמה אליה נסגרה');
  await prisma.workshop.update({ where: { id: workshopId }, data: { waitlistEnabled: enabled } });
  return getWaitlist(workshopId);
}

/** הצטרפות: חבר, לא רשום כבר, בלי הגבלות, ומענה על שאלות ההרשמה */
export async function joinWaitlist(workshopId: number, memberId: number, answers: AnswerInput[]) {
  const w = await loadWorkshop(workshopId);
  if (!waitlistOpen(w)) throw new AppError(409, 'WAITLIST_CLOSED', 'אין כרגע רשימת המתנה לפעילות זו');
  await assertNotRestricted(prisma, memberId, w);
  if (await prisma.waitlistEntry.findUnique({ where: { workshopId_memberId: { workshopId, memberId } } }))
    throw new AppError(409, 'ALREADY_WAITING', 'כבר נמצאים ברשימת ההמתנה');
  validateAnswers(w.questions, answers);
  await prisma.waitlistEntry.create({ data: { workshopId, memberId, answers: JSON.stringify(answers) } });
  return { ok: true };
}

async function entryOf(workshopId: number, entryId: number) {
  const entry = await prisma.waitlistEntry.findFirst({ where: { id: entryId, workshopId } });
  if (!entry) throw notFound('הרשומה ברשימת ההמתנה');
  return entry;
}

export async function removeFromWaitlist(workshopId: number, entryId: number) {
  await entryOf(workshopId, entryId);
  await prisma.waitlistEntry.delete({ where: { id: entryId } });
  return getWaitlist(workshopId);
}

/** הצוות רושם ממתין, גם כשההרשמה סגורה. שאר הבדיקות נשארות */
export async function registerFromWaitlist(workshopId: number, entryId: number) {
  const entry = await entryOf(workshopId, entryId);
  const answers = entry.answers ? (JSON.parse(entry.answers) as AnswerInput[]) : [];
  await registerMember(entry.memberId, workshopId, answers, { source: 'ADMIN', fromWaitlist: true }); // ההרשמה מוציאה מרשימת ההמתנה
  return getWaitlist(workshopId);
}
