/**
 * אזור קשר משפחתי: ערב הורים (עם אורחים ואישור הרשמה), מפגש סיכום, פעילות הורים קבוצתית ורשימות עזר לצוות.
 * כספי האזור הם סכומים לפי אירוע. הוצאות של תהליכי גישור לא נכללות: האפיון לא מגדיר איך משייכים אותן.
 */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { afterRegistration } from '../messaging/workshopMessages';
import { toDateOnly } from '../lib/dates';

export const FAMILY_TYPES = { PARENTS_EVENING: 'ערב הורים / מפגש הורים-ילדים', SUMMARY: 'מפגש סיכום אחרי ערב הורים', PARENTS_ACTIVITY: 'פעילות הורים קבוצתית' } as const;
export const GUEST_RELATIONS = { FATHER: 'אבא', MOTHER: 'אמא', OTHER: 'אחר' } as const;
/** הבחירה בטופס הרישום לערב הורים */
export const FAMILY_CHOICES = {
  FATHER: 'אני מגיע/ה עם אבא',
  MOTHER: 'אני מגיע/ה עם אמא',
  BOTH: 'אני מגיע/ה עם אבא ואמא',
  CONSULT: 'אני רוצה להתייעץ איתכם לגבי האפשרות להשתתף / יש לי קושי סביב הנושא / אני רוצה להגיע אבל יש לי אתגר',
} as const;
export type FamilyChoice = keyof typeof FAMILY_CHOICES;

export const guestsOfChoice = (choice: FamilyChoice) =>
  (choice === 'BOTH' ? ['FATHER', 'MOTHER'] : choice === 'CONSULT' ? [] : [choice]).map((relation) => ({ relation }));

export const settingsSchema = z.object({
  familyType: z.enum(['PARENTS_EVENING', 'SUMMARY', 'PARENTS_ACTIVITY']).nullable(),
  linkedWorkshopId: z.number().int().positive().nullish(),
});
export const guestsSchema = z.object({
  guests: z.array(z.object({
    id: z.number().int().positive().optional(),
    relation: z.enum(['FATHER', 'MOTHER', 'OTHER']),
    relationOther: z.string().trim().max(100).nullish(),
  })).max(2, 'לכל משתתף עד שני אורחים'),
});
export const guestAttendanceSchema = z.object({ guestId: z.number().int().positive(), status: z.enum(['PRESENT', 'ABSENT']).nullable() });
export const parentSchema = z.object({ memberId: z.number().int().positive(), relation: z.enum(['FATHER', 'MOTHER'], { errorMap: () => ({ message: 'יש לבחור את סוג הקרבה' }) }) });
export const suitableSchema = z.object({ suitable: z.boolean() });
export const outreachSchema = z.object({ memberId: z.number().int().positive(), marked: z.boolean() });

const memberName = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;

async function workshopOf(id: number) {
  const w = await prisma.workshop.findUnique({ where: { id } });
  if (!w) throw notFound('הפעילות');
  return w;
}
async function requireType(id: number, type: keyof typeof FAMILY_TYPES) {
  const w = await workshopOf(id);
  if (w.familyType !== type) throw new AppError(409, 'WRONG_FAMILY_TYPE', `הפעולה אפשרית רק ב"${FAMILY_TYPES[type]}"`);
  return w;
}

// ---------- הגדרות הפעילות ----------

export async function setFamilySettings(id: number, input: z.infer<typeof settingsSchema>) {
  const w = await workshopOf(id);
  const linked = input.familyType === 'SUMMARY' ? input.linkedWorkshopId ?? null : null;
  if (input.familyType === 'SUMMARY') {
    const target = linked ? await prisma.workshop.findUnique({ where: { id: linked } }) : null;
    if (!target || target.familyType !== 'PARENTS_EVENING') throw new AppError(400, 'VALIDATION', 'יש לקשר את מפגש הסיכום לערב הורים', { fields: { linkedWorkshopId: 'יש לבחור ערב הורים' } });
  }
  if (w.familyType !== input.familyType) {
    const [guests, parents, pending, active, summaries] = await Promise.all([
      prisma.registrationGuest.count({ where: { registration: { workshopId: id } } }),
      prisma.parentParticipant.count({ where: { workshopId: id } }),
      prisma.registration.count({ where: { workshopId: id, approval: 'PENDING', status: 'ACTIVE' } }),
      prisma.registration.count({ where: { workshopId: id, status: 'ACTIVE' } }),
      prisma.workshop.count({ where: { linkedWorkshopId: id } }),
    ]);
    if (guests || parents || pending || summaries) throw new AppError(409, 'FAMILY_TYPE_IN_USE', 'אי אפשר לשנות את הסוג: כבר יש אורחים, משתתפים, הרשמות שממתינות לאישור או מפגש סיכום מקושר');
    if (input.familyType === 'PARENTS_ACTIVITY' && active) throw new AppError(409, 'FAMILY_TYPE_IN_USE', 'בפעילות הורים אין הרשמת חברים, וכבר יש חברים רשומים');
  }
  await prisma.workshop.update({ where: { id }, data: { familyType: input.familyType, linkedWorkshopId: linked } });
  return workshopFamily(id);
}

/** כל מה שכרטיס פעילות צריך בשביל קשר משפחתי */
export async function workshopFamily(id: number) {
  const w = await workshopOf(id);
  const [regs, parents, sessions, evenings] = await Promise.all([
    w.familyType === 'PARENTS_EVENING'
      ? prisma.registration.findMany({ where: { workshopId: id, status: 'ACTIVE' }, include: { member: true, guests: { include: { attendance: true }, orderBy: { id: 'asc' } } }, orderBy: { registeredAt: 'asc' } })
      : Promise.resolve([]),
    prisma.parentParticipant.findMany({ where: { workshopId: id }, include: { member: true }, orderBy: { id: 'asc' } }),
    prisma.workshopSession.findMany({ where: { workshopId: id }, orderBy: { date: 'asc' } }),
    prisma.workshop.findMany({ where: { familyType: 'PARENTS_EVENING', id: { not: id } }, select: { id: true, name: true }, orderBy: { id: 'desc' } }),
  ]);
  return {
    familyType: w.familyType,
    linkedWorkshopId: w.linkedWorkshopId,
    linkedWorkshopName: evenings.find((e) => e.id === w.linkedWorkshopId)?.name ?? null,
    types: FAMILY_TYPES,
    relations: GUEST_RELATIONS,
    choices: FAMILY_CHOICES,
    parentsEvenings: evenings,
    sessions: sessions.map((s) => ({ id: s.id, date: toDateOnly(s.date)! })),
    registrations: regs.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      memberName: memberName(r.member),
      approval: r.approval,
      source: r.source,
      familyChoice: r.familyChoice,
      guests: r.guests.map((g) => ({ id: g.id, relation: g.relation, relationOther: g.relationOther, attendance: Object.fromEntries(g.attendance.map((a) => [a.sessionId, a.status])) })),
    })),
    parents: parents.map((p) => ({ id: p.id, memberId: p.memberId, memberName: memberName(p.member), relation: p.relation })),
  };
}

// ---------- אישור הרשמה ואורחים ----------

async function pendingRegistration(registrationId: number) {
  const r = await prisma.registration.findUnique({ where: { id: registrationId } });
  if (!r) throw notFound('ההרשמה');
  if (r.status !== 'ACTIVE' || r.approval !== 'PENDING') throw new AppError(409, 'NOT_PENDING', 'ההרשמה אינה ממתינה לאישור');
  return r;
}

/** אישור: רק עכשיו נשלחים אישור ההרשמה והתזכורות */
export async function approve(registrationId: number) {
  const r = await pendingRegistration(registrationId);
  await prisma.registration.update({ where: { id: registrationId }, data: { approval: 'APPROVED' } });
  await afterRegistration(registrationId);
  return workshopFamily(r.workshopId);
}

/** דחייה: האפיון לא מגדיר הודעה לחבר, ולכן לא נשלחת הודעה אוטומטית */
export async function reject(registrationId: number) {
  const r = await pendingRegistration(registrationId);
  await prisma.registration.update({ where: { id: registrationId }, data: { approval: 'REJECTED', status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'ההרשמה לא אושרה' } });
  return workshopFamily(r.workshopId);
}

export async function setGuests(registrationId: number, input: z.infer<typeof guestsSchema>) {
  const r = await prisma.registration.findUnique({ where: { id: registrationId }, include: { guests: true } });
  if (!r) throw notFound('ההרשמה');
  if (r.status !== 'ACTIVE') throw new AppError(409, 'REGISTRATION_CANCELLED', 'ההרשמה בוטלה');
  await requireType(r.workshopId, 'PARENTS_EVENING');
  if (input.guests.some((g) => g.relation === 'OTHER' && !g.relationOther)) throw new AppError(400, 'VALIDATION', 'יש לפרט את הקשר של האורח', { fields: { relationOther: 'שדה חובה' } });
  const keep = new Set(input.guests.flatMap((g) => (g.id && r.guests.some((x) => x.id === g.id) ? [g.id] : [])));
  await prisma.$transaction([
    prisma.registrationGuest.deleteMany({ where: { registrationId, id: { notIn: [...keep] } } }),
    ...input.guests.map((g) => {
      const data = { relation: g.relation, relationOther: g.relation === 'OTHER' ? g.relationOther! : null };
      return g.id && keep.has(g.id) ? prisma.registrationGuest.update({ where: { id: g.id }, data }) : prisma.registrationGuest.create({ data: { ...data, registrationId } });
    }),
  ]);
  return workshopFamily(r.workshopId);
}

/** נוכחות פרטנית של אורח במפגש */
export async function setGuestAttendance(sessionId: number, input: z.infer<typeof guestAttendanceSchema>) {
  const [session, guest] = await Promise.all([
    prisma.workshopSession.findUnique({ where: { id: sessionId } }),
    prisma.registrationGuest.findUnique({ where: { id: input.guestId }, include: { registration: true } }),
  ]);
  if (!session) throw notFound('המפגש');
  if (!guest || guest.registration.workshopId !== session.workshopId) throw new AppError(400, 'INVALID_GUEST', 'האורח אינו שייך לפעילות של המפגש');
  if (guest.registration.status !== 'ACTIVE' || guest.registration.approval === 'PENDING') throw new AppError(409, 'NOT_APPROVED', 'אפשר לסמן נוכחות רק להרשמה פעילה ומאושרת');
  const where = { guestId_sessionId: { guestId: input.guestId, sessionId } };
  if (input.status === null) await prisma.guestAttendance.deleteMany({ where: { guestId: input.guestId, sessionId } });
  else await prisma.guestAttendance.upsert({ where, create: { guestId: input.guestId, sessionId, status: input.status }, update: { status: input.status } });
  return workshopFamily(session.workshopId);
}

// ---------- פעילות הורים קבוצתית ----------

/** מפגש סיכום: מוסיף כמשתתפים צפויים את כל מי שסומנו כנוכחים בערב ההורים המקושר (בלי הודעות ובלי בדיקות הרשמה), ואז מסמנים נוכחות כרגיל */
export async function importEveningAttendees(summaryId: number) {
  const w = await requireType(summaryId, 'SUMMARY');
  if (!w.linkedWorkshopId) throw new AppError(409, 'NOT_LINKED', 'מפגש הסיכום לא מקושר לערב הורים');
  const [present, existing] = await Promise.all([
    prisma.registration.findMany({ where: { workshopId: w.linkedWorkshopId, status: 'ACTIVE', attendance: { some: { status: 'PRESENT' } }, member: { hiddenAt: null } }, select: { memberId: true } }),
    prisma.registration.findMany({ where: { workshopId: summaryId, status: 'ACTIVE' }, select: { memberId: true } }),
  ]);
  const have = new Set(existing.map((r) => r.memberId));
  const fresh = [...new Set(present.map((r) => r.memberId))].filter((id) => !have.has(id));
  if (fresh.length) await prisma.registration.createMany({ data: fresh.map((memberId) => ({ memberId, workshopId: summaryId, source: 'ADMIN' })) });
  return { added: fresh.length, alreadyThere: present.length ? new Set(present.map((r) => r.memberId)).size - fresh.length : 0 };
}

export async function addParent(workshopId: number, input: z.infer<typeof parentSchema>) {
  await requireType(workshopId, 'PARENTS_ACTIVITY');
  if (!(await prisma.member.findUnique({ where: { id: input.memberId } }))) throw notFound('החבר');
  const key = { workshopId, memberId: input.memberId, relation: input.relation };
  if (await prisma.parentParticipant.findFirst({ where: key })) throw new AppError(409, 'ALREADY_ADDED', 'ההורה כבר מסומן כמשתתף');
  await prisma.parentParticipant.create({ data: key });
  return workshopFamily(workshopId);
}
export async function removeParent(workshopId: number, participantId: number) {
  const { count } = await prisma.parentParticipant.deleteMany({ where: { id: participantId, workshopId } });
  if (!count) throw notFound('המשתתף');
  return workshopFamily(workshopId);
}

// ---------- אזור קשר משפחתי ----------

const attendedEveningWhere = { attendance: { some: { status: 'PRESENT' } }, workshop: { familyType: 'PARENTS_EVENING' } };

/** רשימות העזר לצוות לקראת ערב הורים, ואירועי האזור. outreachFor: ערב ההורים שלקראתו מסמנים למי לפנות */
export async function overview(outreachFor?: number) {
  const [events, members, attended, marks] = await Promise.all([
    prisma.workshop.findMany({
      where: { familyType: { not: null } },
      include: { sessions: { orderBy: { date: 'asc' } }, _count: { select: { registrations: { where: { status: 'ACTIVE' } }, parentLinks: true } } },
      orderBy: { id: 'desc' },
    }),
    prisma.member.findMany({ where: { status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true, phone: true, status: true, familySuitable: true }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }] }),
    prisma.registration.findMany({ where: attendedEveningWhere, select: { memberId: true }, distinct: ['memberId'] }),
    outreachFor ? prisma.outreachMark.findMany({ where: { workshopId: outreachFor } }) : Promise.resolve([]),
  ]);
  const pendingByWorkshop = await prisma.registration.groupBy({ by: ['workshopId'], where: { status: 'ACTIVE', approval: 'PENDING' }, _count: true });
  const came = new Set(attended.map((a) => a.memberId));
  const marked = new Set(marks.map((m) => m.memberId));
  return {
    types: FAMILY_TYPES,
    events: events.map((w) => ({
      id: w.id, name: w.name, familyType: w.familyType!, status: w.status,
      date: toDateOnly(w.sessions[0]?.date),
      participants: w.familyType === 'PARENTS_ACTIVITY' ? w._count.parentLinks : w._count.registrations,
      pending: pendingByWorkshop.find((p) => p.workshopId === w.id)?._count ?? 0,
    })),
    members: members.map((m) => ({ id: m.id, name: memberName(m), phone: m.phone, status: m.status, suitable: m.familySuitable, attendedEvening: came.has(m.id), outreach: marked.has(m.id) })),
  };
}

export async function setSuitable(memberId: number, suitable: boolean) {
  await prisma.member.update({ where: { id: memberId }, data: { familySuitable: suitable } }).catch(() => { throw notFound('החבר'); });
  return { ok: true };
}

export async function setOutreach(workshopId: number, input: z.infer<typeof outreachSchema>) {
  await requireType(workshopId, 'PARENTS_EVENING');
  const key = { workshopId, memberId: input.memberId };
  if (input.marked) await prisma.outreachMark.upsert({ where: { workshopId_memberId: key }, create: key, update: {} });
  else await prisma.outreachMark.deleteMany({ where: key });
  return { ok: true };
}

// ---------- כספים ותכניות אישיות של האזור ----------

/** סכומים לפי אירוע בלבד, בלי שמות: נפתח גם לבעלי הרשאת כספים שאין להם גישה לאזור */
export async function finance() {
  // כסף של אירוע שהוסר עדיין נספר, ולכן בלי סינון המוסתרים
  const events = await prisma.workshop.findMany({
    where: { familyType: { not: null }, hiddenAt: undefined },
    include: { sessions: { orderBy: { date: 'asc' }, take: 1 } },
    orderBy: { id: 'desc' },
  });
  const ids = events.map((w) => w.id);
  const [expenses, donations] = await Promise.all([
    prisma.expense.findMany({ where: { workshopId: { in: ids }, cancelledAt: null }, select: { workshopId: true, amount: true, paidDate: true } }),
    prisma.incomeUnit.findMany({ where: { workshopId: { in: ids }, cancelledAt: null }, include: { lines: { where: { cancelledAt: null, receivedDate: { not: null } } } } }),
  ]);
  const sum = (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) * 100) / 100;
  const rows = events.map((w) => {
    const own = expenses.filter((e) => e.workshopId === w.id);
    const given = donations.filter((d) => d.workshopId === w.id);
    return {
      id: w.id, name: w.name, familyType: w.familyType!, date: toDateOnly(w.sessions[0]?.date),
      expenses: sum(own.map((e) => e.amount ?? 0)),
      expensesPaid: sum(own.filter((e) => e.paidDate).map((e) => e.amount ?? 0)),
      donations: sum(given.map((d) => d.amount)),
      donationsReceived: sum(given.flatMap((d) => d.lines.map((l) => l.amount))),
    };
  });
  const total = (k: 'expenses' | 'expensesPaid' | 'donations' | 'donationsReceived') => sum(rows.map((r) => r[k]));
  return { types: FAMILY_TYPES, rows, totals: { expenses: total('expenses'), expensesPaid: total('expensesPaid'), donations: total('donations'), donationsReceived: total('donationsReceived') } };
}

/** תכניות פעילות עם צורך "קשרים משפחתיים", לחבר שיש לו גישור פעיל */
export async function plans() {
  const mediations = await prisma.mediationCase.findMany({ where: { status: 'ACTIVE' }, select: { id: true, memberId: true } });
  const found = await prisma.personalPlan.findMany({
    where: { status: 'ACTIVE', memberId: { in: mediations.map((m) => m.memberId) } },
    include: { member: true },
    orderBy: { id: 'desc' },
  });
  return found
    .filter((p) => (JSON.parse(p.needs || '[]') as { code: string }[]).some((n) => n.code === 'FAMILY_TIES'))
    .map((p) => ({ planId: p.id, memberId: p.memberId, memberName: memberName(p.member), socialWorker: p.socialWorker, mediationId: mediations.find((m) => m.memberId === p.memberId)!.id }));
}

/** החלק "קשר משפחתי" בכרטיס חבר */
export async function memberFamily(memberId: number) {
  const m = await prisma.member.findUnique({ where: { id: memberId } });
  if (!m) throw notFound('החבר');
  const [regs, asParent, mediations] = await Promise.all([
    prisma.registration.findMany({ where: { memberId, attendance: { some: { status: 'PRESENT' } }, workshop: { familyType: { not: null } } }, include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } } }),
    prisma.parentParticipant.findMany({ where: { memberId }, include: { workshop: { include: { sessions: { orderBy: { date: 'asc' } } } } } }),
    prisma.mediationCase.findMany({ where: { memberId }, orderBy: { startDate: 'desc' } }),
  ]);
  const event = (w: (typeof regs)[number]['workshop'], note: string | null) => ({ workshopId: w.id, name: w.name, familyType: w.familyType!, date: toDateOnly(w.sessions[0]?.date), note });
  return {
    suitable: m.familySuitable,
    types: FAMILY_TYPES,
    events: [
      ...regs.map((r) => event(r.workshop, null)),
      ...asParent.map((p) => event(p.workshop, `השתתף/ה: ${GUEST_RELATIONS[p.relation as 'FATHER' | 'MOTHER']}`)),
    ].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
    mediations: mediations.map((c) => ({ id: c.id, mediator: c.mediator, status: c.status, startDate: toDateOnly(c.startDate)! })),
  };
}
