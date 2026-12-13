import { prisma } from '../db';
import { currentActorName, currentUser } from '../auth/context';
import { seesSocial } from '../auth/permissions';
import { AppError, notFound } from '../errors';
import { addDays, parseDateOnly, toDateOnly, todayDateOnly } from '../lib/dates';
import { REMOVAL_KINDS, getMember, memberDto } from './memberService';
import { cancelForRemoval } from './registrationService';

/** סטטוס חבר, הרחקות ודוח חברים לא פעילים (שלב א׳ של עדכון האפיון, נובמבר 2026) */

export interface RemovalInput {
  kind: (typeof REMOVAL_KINDS)[number];
  date?: string | null;
  reason: string;
  description?: string | null;
  handledBy?: string | null;
  endDate?: string | null;
  condition?: string | null;
  complaintId?: number | null;
}

export interface ReturnInput {
  contactedPerson: string;
  contactMethod: string;
  contactDate: string;
  contactContent: string;
  conditions?: string | null;
  note?: string | null;
}

const STATUS_OF_KIND = { TEMPORARY: 'REMOVED_TEMP', CONDITIONAL: 'REMOVED_CONDITIONAL', PERMANENT: 'REMOVED_PERMANENT' } as const;

const fieldError = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });

type RemovalRow = Awaited<ReturnType<typeof prisma.memberRemoval.findFirstOrThrow>>;

export const removalDto = (r: RemovalRow) => ({
  id: r.id,
  kind: r.kind,
  date: toDateOnly(r.date),
  reason: r.reason,
  description: r.description,
  handledBy: r.handledBy,
  endDate: toDateOnly(r.endDate),
  condition: r.condition,
  complaintId: r.complaintId,
  returnedAt: toDateOnly(r.returnedAt),
  returnedBy: r.returnedBy,
  returnNote: r.returnNote,
  contactedPerson: r.contactedPerson,
  contactMethod: r.contactMethod,
  contactDate: toDateOnly(r.contactDate),
  contactContent: r.contactContent,
  returnConditions: r.returnConditions,
  active: !r.returnedAt,
  // חזרה: לא מהרחקה לצמיתות, ורק מתאריך הסיום
  canReturn: !r.returnedAt && r.kind !== 'PERMANENT' && (!r.endDate || toDateOnly(r.endDate)! <= todayDateOnly()),
  // הסטטוס לא משתנה אוטומטית: הרחקה זמנית שתאריך הסיום שלה עבר ממתינה להחלטת איש צוות
  endDatePassed: !r.returnedAt && !!r.endDate && toDateOnly(r.endDate)! < todayDateOnly(),
});

export async function listRemovals(memberId: number) {
  await getMember(memberId);
  const rows = await prisma.memberRemoval.findMany({ where: { memberId }, orderBy: [{ date: 'desc' }, { id: 'desc' }] });
  const user = currentUser();
  const social = !!user && seesSocial(user.role);
  // תוכן שהגיע מתלונה הוא מידע סוציאלי: מוסתר ממי שאין לו גישה לאזור
  return rows.map(removalDto).map((r) => (!social && r.complaintId ? { ...r, description: null, reason: 'פרטים זמינים לצוות הסוציאלי', contactContent: null, returnConditions: null, complaintId: null } : r));
}

export async function addRemoval(memberId: number, input: RemovalInput) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  if (m.status.startsWith('REMOVED')) throw new AppError(409, 'ALREADY_REMOVED', 'החבר כבר מורחק. יש להחזיר אותו מההרחקה לפני הרחקה חדשה');
  if (input.kind === 'TEMPORARY' && !input.endDate) throw fieldError('endDate', 'יש להזין תאריך סיום להרחקה זמנית');
  if (input.kind === 'CONDITIONAL' && !input.condition) throw fieldError('condition', 'יש להזין את התנאי לחזרה');
  if (input.kind === 'CONDITIONAL' && !input.endDate) throw fieldError('endDate', 'יש להזין תאריך סיום להרחקה על תנאי');
  const date = parseDateOnly(input.date ?? todayDateOnly());
  if (input.endDate && parseDateOnly(input.endDate) < date) throw fieldError('endDate', 'תאריך הסיום קודם לתאריך ההרחקה');
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.memberRemoval.create({
      data: {
        memberId,
        kind: input.kind,
        date,
        reason: input.reason,
        description: input.description ?? null,
        handledBy: input.handledBy ?? currentActorName(),
        endDate: input.kind !== 'PERMANENT' && input.endDate ? parseDateOnly(input.endDate) : null,
        condition: input.kind === 'CONDITIONAL' ? input.condition ?? null : null,
        complaintId: input.complaintId ?? null,
      },
    });
    await tx.member.update({ where: { id: memberId }, data: { status: STATUS_OF_KIND[input.kind] } });
    return created;
  });
  await cancelForRemoval(memberId); // גם כשההרחקה נפתחת מתוך תלונה
  return removalDto(row);
}

/** החזרה מהרחקה: ידנית בלבד, ביוזמת החבר. לא מתבצעת אוטומטית גם אחרי תאריך הסיום */
export async function returnFromRemoval(memberId: number, removalId: number, input: ReturnInput) {
  const r = await prisma.memberRemoval.findFirst({ where: { id: removalId, memberId } });
  if (!r) throw notFound('ההרחקה');
  if (r.returnedAt) throw new AppError(409, 'ALREADY_RETURNED', 'החבר כבר הוחזר מהרחקה זו');
  if (r.kind === 'PERMANENT') throw new AppError(409, 'PERMANENT_REMOVAL', 'אין ביטול להרחקה לצמיתות');
  if (r.endDate && toDateOnly(r.endDate)! > todayDateOnly()) throw new AppError(409, 'TOO_EARLY', 'אפשר להחזיר את החבר רק מתאריך סיום ההרחקה');
  await prisma.$transaction(async (tx) => {
    await tx.memberRemoval.update({ where: { id: r.id }, data: {
      returnedAt: new Date(), returnedBy: currentActorName(), returnNote: input.note ?? null,
      contactedPerson: input.contactedPerson, contactMethod: input.contactMethod, contactDate: parseDateOnly(input.contactDate),
      contactContent: input.contactContent, returnConditions: input.conditions ?? null,
    } });
    const stillOpen = await tx.memberRemoval.count({ where: { memberId, returnedAt: null, id: { not: r.id } } });
    if (!stillOpen) await tx.member.update({ where: { id: memberId }, data: { status: 'ACTIVE' } });
  });
  return listRemovals(memberId);
}

/** העברה ידנית ל"לא פעיל", ל"חבר מרחוק" ובחזרה. חבר מורחק משנה סטטוס רק דרך ההרחקות */
export async function setActiveState(memberId: number, status: 'ACTIVE' | 'REMOTE' | 'INACTIVE', reason?: string | null) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  if (m.status.startsWith('REMOVED')) throw new AppError(409, 'MEMBER_REMOVED', 'חבר מורחק משנה סטטוס רק דרך החזרה מהרחקה');
  return memberDto(await prisma.member.update({ where: { id: memberId }, data: { status, inactiveReason: status === 'INACTIVE' ? reason ?? null : null } }));
}

/** ההתראה בוטלה: החבר מגיע לפעילויות שאינן מתועדות, ולכן הוא פעיל */
export async function confirmActivity(memberId: number) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  return memberDto(await prisma.member.update({ where: { id: memberId }, data: { activityConfirmedAt: new Date() } }));
}

/** חברים פעילים בלי פעילות מתועדת שנה (ומוכרים לפחות שנה), שאיש צוות עוד לא אישר כפעילים. לא משנה סטטוס */
export async function inactiveCandidates() {
  const since = parseDateOnly(addDays(todayDateOnly(), -365));
  const [sessions, meals, scholarships] = await Promise.all([
    prisma.attendance.findMany({ where: { status: 'PRESENT', session: { date: { gte: since } } }, select: { registration: { select: { memberId: true } } } }),
    prisma.shabbatInvitation.findMany({ where: { attended: true, meal: { date: { gte: since } } }, select: { memberId: true } }),
    prisma.scholarshipAttendance.findMany({ where: { session: { date: { gte: toDateOnly(since)! } } }, select: { participant: { select: { memberId: true } } } }),
  ]);
  const activeIds = new Set([...sessions.map((a) => a.registration.memberId), ...meals.map((a) => a.memberId), ...scholarships.map((a) => a.participant.memberId)]);
  const members = await prisma.member.findMany({
    where: { status: 'ACTIVE', joinDate: { lte: since }, OR: [{ activityConfirmedAt: null }, { activityConfirmedAt: { lt: since } }] },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
  return members.filter((m) => !activeIds.has(m.id)).map(memberDto);
}
