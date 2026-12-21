/**
 * סעודות שבת: סוג אירוע נפרד מסדנה ומאירוע רגיל.
 * הזמנות נשלחות בגלים, כל מוזמן מאשר בקישור אישי, ואם לא ענה בתוך התוקף ההזמנה פגה (נגזר, בלי משימה ברקע).
 * בשבת לא מסמנים נוכחות: הצוות מסמן אחרי הסעודה מי הגיע מבין המוזמנים.
 */
import crypto from 'crypto';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { DEFAULT_TEMPLATES } from '../messaging/templates';

export const DEFAULT_RESPONSE_DAYS = 2;
const DAY = 24 * 60 * 60 * 1000;

export type InvitationState = 'INVITED' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED';
type Inv = { status: string; expiresAt: Date };
/** "פג תוקף" נגזר: הזמנה שלא נענתה והזמן שנקבע חלף */
export const stateOf = (i: Inv, now = new Date()): InvitationState =>
  i.status === 'INVITED' && i.expiresAt <= now ? 'EXPIRED' : (i.status as InvitationState);

const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const linkOf = (token: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/shabbat/${token}`;

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').refine((s) => !Number.isNaN(parseDateOnly(s).getTime()) && toDateOnly(parseDateOnly(s)) === s, 'תאריך לא תקין');
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const mealCreateSchema = z.object({
  date: dateField,
  invitationText: optText(1500),
  responseDays: z.number().int().min(1).max(14).default(DEFAULT_RESPONSE_DAYS),
  notes: optText(1000),
});
export const mealUpdateSchema = z.object({
  date: dateField.optional(),
  invitationText: optText(1500).optional(),
  responseDays: z.number().int().min(1).max(14).optional(),
  expensesAmount: z.number().min(0).max(1_000_000).nullish().optional(),
  expensesNote: optText(500).optional(),
  notes: optText(1000).optional(),
});
export const invitationsSchema = z.object({ memberIds: z.array(z.number().int().positive()).min(1).max(500) });
export const attendanceSchema = z.object({ attendedMemberIds: z.array(z.number().int().positive()).max(500) });

const withInvitations = { invitations: { include: { member: { select: { firstName: true, lastName: true } } }, orderBy: { invitedAt: 'asc' as const } } };
type MealFull = NonNullable<Awaited<ReturnType<typeof loadMeal>>>;
async function loadMeal(id: number) {
  return prisma.shabbatMeal.findUnique({ where: { id }, include: withInvitations });
}
async function getMeal(id: number) {
  const m = await loadMeal(id);
  if (!m) throw notFound('הסעודה');
  return m;
}

function counts(m: MealFull, now = new Date()) {
  const states = m.invitations.map((i) => stateOf(i, now));
  const n = (s: InvitationState) => states.filter((x) => x === s).length;
  return { invited: states.length, confirmed: n('CONFIRMED'), declined: n('DECLINED'), ignored: n('EXPIRED'), pending: n('INVITED'), attended: m.invitations.filter((i) => i.attended === true).length };
}

const mealFields = (m: MealFull) => ({
  id: m.id, date: toDateOnly(m.date)!, status: m.status, invitationText: m.invitationText, responseDays: m.responseDays,
  expensesAmount: m.expensesAmount, expensesNote: m.expensesNote, notes: m.notes,
});

function detailOf(m: MealFull) {
  const now = new Date();
  const invitations = m.invitations.map((i) => ({
    id: i.id, memberId: i.memberId, memberName: `${i.member.firstName} ${i.member.lastName}`, status: stateOf(i, now),
    invitedAt: i.invitedAt.toISOString(), expiresAt: i.expiresAt.toISOString(), respondedAt: i.respondedAt?.toISOString() ?? null, attended: i.attended,
  }));
  return { ...mealFields(m), counts: counts(m, now), invitations, finalList: invitations.filter((i) => i.status === 'CONFIRMED') };
}

export async function mealMeta() {
  return { defaultText: await defaultInvitationText(), defaultResponseDays: DEFAULT_RESPONSE_DAYS };
}

export async function listMeals() {
  const rows = await prisma.shabbatMeal.findMany({ orderBy: { date: 'desc' }, include: withInvitations });
  return rows.map((m) => ({ ...mealFields(m), ...counts(m) }));
}

export async function mealDetail(id: number) {
  return detailOf(await getMeal(id));
}

export async function createMeal(input: z.infer<typeof mealCreateSchema>) {
  const m = await prisma.shabbatMeal.create({
    data: { date: parseDateOnly(input.date), invitationText: input.invitationText, responseDays: input.responseDays, notes: input.notes, createdByName: currentActorName() },
  });
  return mealDetail(m.id);
}

export async function updateMeal(id: number, input: z.infer<typeof mealUpdateSchema>) {
  await getMeal(id);
  await prisma.shabbatMeal.update({
    where: { id },
    data: {
      ...(input.date !== undefined && { date: parseDateOnly(input.date) }),
      ...(input.invitationText !== undefined && { invitationText: input.invitationText }),
      ...(input.responseDays !== undefined && { responseDays: input.responseDays }),
      ...(input.expensesAmount !== undefined && { expensesAmount: input.expensesAmount }),
      ...(input.expensesNote !== undefined && { expensesNote: input.expensesNote }),
      ...(input.notes !== undefined && { notes: input.notes }),
    },
  });
  return mealDetail(id);
}

export async function cancelMeal(id: number) {
  const m = await getMeal(id);
  if (m.status === 'HELD') throw new AppError(409, 'MEAL_HELD', 'אי אפשר לבטל סעודה שכבר התקיימה');
  await prisma.shabbatMeal.update({ where: { id }, data: { status: 'CANCELLED' } });
  return mealDetail(id);
}

// ---------- מדד הזמנות לחבר ----------

/** מספר ההזמנות חלקי חודשי החברות (לפחות חודש), כמו BMI. מי שלא הוזמן אף פעם: 0 */
const monthsInClub = (joinDate: Date, now: Date) => Math.max(1, Math.floor((now.getTime() - joinDate.getTime()) / (30.44 * DAY)));
const indexOf = (invited: number, joinDate: Date, now: Date) => Math.round((invited / monthsInClub(joinDate, now)) * 100) / 100;
const daysSince = (d: Date | null, now: Date) => (d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY)) : null);

async function stats(memberIds: number[], now: Date) {
  const rows = await prisma.shabbatInvitation.findMany({ where: { memberId: { in: memberIds } }, select: { memberId: true, invitedAt: true, attended: true } });
  const by = new Map<number, { invited: number; attended: number; last: Date | null }>();
  for (const r of rows) {
    const s = by.get(r.memberId) ?? { invited: 0, attended: 0, last: null };
    s.invited += 1;
    if (r.attended === true) s.attended += 1;
    if (!s.last || r.invitedAt > s.last) s.last = r.invitedAt;
    by.set(r.memberId, s);
  }
  return (memberId: number, joinDate: Date) => {
    const s = by.get(memberId) ?? { invited: 0, attended: 0, last: null };
    return { invitedCount: s.invited, attendedCount: s.attended, lastInvitedAt: s.last?.toISOString() ?? null, daysSinceLastInvite: daysSince(s.last, now), index: indexOf(s.invited, joinDate, now) };
  };
}

/** חברים פעילים שאפשר להזמין לסעודה: בלי הזמנה בתוקף אליה, עם הזמן והמדד לצורך מיון */
export async function candidates(mealId: number) {
  const m = await getMeal(mealId);
  const now = new Date();
  const blocked = new Set(m.invitations.filter((i) => stateOf(i, now) !== 'EXPIRED').map((i) => i.memberId));
  const members = await prisma.member.findMany({ where: { status: 'ACTIVE', probations: { none: { endedAt: null } } }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }] });
  const stat = await stats(members.map((x) => x.id), now);
  return members
    .filter((x) => !blocked.has(x.id))
    .map((x) => ({ memberId: x.id, name: `${x.firstName} ${x.lastName}`, phone: x.phone, ...stat(x.id, x.joinDate) }));
}

export async function memberShabbat(memberId: number) {
  const member = await prisma.member.findUnique({ where: { id: memberId } });
  if (!member) throw notFound('החבר');
  const now = new Date();
  const stat = (await stats([memberId], now))(memberId, member.joinDate);
  const mine = await prisma.shabbatInvitation.findMany({ where: { memberId }, include: { meal: true }, orderBy: { meal: { date: 'desc' } } });
  const today = parseDateOnly(todayDateOnly());
  const row = (i: (typeof mine)[number]) => ({ mealId: i.mealId, date: toDateOnly(i.meal.date)!, mealStatus: i.meal.status, status: stateOf(i, now), attended: i.attended });
  return {
    ...stat,
    upcoming: mine.filter((i) => i.meal.status === 'PLANNED' && i.meal.date >= today).map(row),
    history: mine.filter((i) => !(i.meal.status === 'PLANNED' && i.meal.date >= today)).map(row),
  };
}

// ---------- הזמנות ----------

type Skip = { memberId: number; reason: 'ALREADY_INVITED' | 'NOT_ACTIVE' | 'NOT_FOUND' };

async function sendInvitation(meal: { date: Date; invitationText: string | null; responseDays: number }, inv: { id: number; memberId: number; token: string }) {
  try {
    await sendToMember({
      memberId: inv.memberId,
      templateKey: 'shabbat.invitation',
      vars: { תאריך: fmtDate(meal.date), 'ימים לאישור': meal.responseDays, קישור: linkOf(inv.token) },
      bodyOverride: meal.invitationText ?? undefined,
      appendLine: `לאישור או ביטול: ${linkOf(inv.token)}`,
      related: { type: 'SHABBAT_INVITATION', id: inv.id },
    });
  } catch {
    /* ההזמנה נשמרה. כשל בשליחה נראה בתיבת היוצאות */
  }
}

export async function inviteMembers(mealId: number, memberIds: number[]) {
  const meal = await getMeal(mealId);
  if (meal.status !== 'PLANNED') throw new AppError(409, 'MEAL_CLOSED', meal.status === 'CANCELLED' ? 'הסעודה בוטלה, אי אפשר להזמין' : 'הסעודה כבר התקיימה');
  const now = new Date();
  const skipped: Skip[] = [];
  let invited = 0;
  for (const memberId of [...new Set(memberIds)]) {
    const member = await prisma.member.findUnique({ where: { id: memberId }, select: { id: true, status: true } });
    if (!member) { skipped.push({ memberId, reason: 'NOT_FOUND' }); continue; }
    if (member.status !== 'ACTIVE') { skipped.push({ memberId, reason: 'NOT_ACTIVE' }); continue; }
    const expiresAt = new Date(now.getTime() + meal.responseDays * DAY);
    const old = meal.invitations.find((i) => i.memberId === memberId);
    if (old && stateOf(old, now) !== 'EXPIRED') { skipped.push({ memberId, reason: 'ALREADY_INVITED' }); continue; }
    const inv = old
      ? await prisma.shabbatInvitation.update({ where: { id: old.id }, data: { status: 'INVITED', invitedAt: now, expiresAt, respondedAt: null } })
      : await prisma.shabbatInvitation.create({ data: { mealId, memberId, token: crypto.randomBytes(18).toString('base64url'), expiresAt } });
    await sendInvitation(meal, inv);
    invited += 1;
  }
  return { invited, skipped, meal: await mealDetail(mealId) };
}

// ---------- סימון נוכחות אחרי הסעודה ----------

export async function markAttendance(mealId: number, attendedMemberIds: number[]) {
  const meal = await getMeal(mealId);
  if (meal.status === 'CANCELLED') throw new AppError(409, 'MEAL_CLOSED', 'הסעודה בוטלה');
  const invited = new Set(meal.invitations.map((i) => i.memberId));
  if (attendedMemberIds.some((id) => !invited.has(id))) throw new AppError(400, 'NOT_INVITED', 'אפשר לסמן רק מי שהוזמן לסעודה');
  const came = new Set(attendedMemberIds);
  await prisma.$transaction([
    ...meal.invitations.map((i) => prisma.shabbatInvitation.update({ where: { id: i.id }, data: { attended: came.has(i.memberId) } })),
    prisma.shabbatMeal.update({ where: { id: mealId }, data: { status: 'HELD' } }),
  ]);
  return mealDetail(mealId);
}

// ---------- הקישור האישי (ציבורי) ----------

async function byToken(token: string) {
  const inv = await prisma.shabbatInvitation.findUnique({ where: { token }, include: { meal: true, member: { select: { firstName: true } } } });
  if (!inv) throw notFound('ההזמנה');
  return inv;
}

function publicState(inv: Awaited<ReturnType<typeof byToken>>) {
  if (inv.meal.status === 'CANCELLED') return 'CANCELLED' as const;
  if (toDateOnly(inv.meal.date)! < todayDateOnly()) return 'OVER' as const;
  return stateOf(inv) === 'EXPIRED' ? ('EXPIRED' as const) : ('OPEN' as const);
}

export async function shabbatInfo(token: string) {
  const inv = await byToken(token);
  return {
    firstName: inv.member.firstName, date: toDateOnly(inv.meal.date)!, state: publicState(inv),
    answer: inv.status === 'CONFIRMED' || inv.status === 'DECLINED' ? inv.status : null,
    expiresAt: inv.expiresAt.toISOString(),
  };
}

const BLOCKED: Record<'CANCELLED' | 'OVER' | 'EXPIRED', string> = {
  CANCELLED: 'הסעודה בוטלה',
  OVER: 'הסעודה כבר התקיימה',
  EXPIRED: 'כבר אי אפשר לאשר, חלף הזמן שנקבע לתשובה. אפשר לפנות אלינו',
};

async function respond(token: string, answer: 'CONFIRMED' | 'DECLINED') {
  const inv = await byToken(token);
  const state = publicState(inv);
  if (state !== 'OPEN') throw new AppError(409, 'NOT_OPEN', BLOCKED[state]);
  const now = new Date();
  await prisma.shabbatInvitation.update({ where: { id: inv.id }, data: { status: answer, respondedAt: now, confirmedAt: answer === 'CONFIRMED' ? inv.confirmedAt ?? now : inv.confirmedAt } });
  return shabbatInfo(token);
}
export const shabbatConfirm = (token: string) => respond(token, 'CONFIRMED');
export const shabbatDecline = (token: string) => respond(token, 'DECLINED');

// ---------- חריגות בכרטיס חבר ----------

export type ShabbatException = { id: string; type: 'SHABBAT_DECLINED' | 'SHABBAT_NO_SHOW'; workshopId: null; workshopName: string; date: string; details: string | null };

export async function memberShabbatExceptions(memberId: number): Promise<ShabbatException[]> {
  const rows = await prisma.shabbatInvitation.findMany({ where: { memberId }, include: { meal: true } });
  return rows.flatMap((i): ShabbatException[] => {
    const date = i.meal.date.toISOString();
    const base = { id: `s${i.id}`, workshopId: null, workshopName: 'סעודת שבת', date };
    if (i.status === 'DECLINED' && i.confirmedAt) return [{ ...base, type: 'SHABBAT_DECLINED', details: 'אישר הגעה ואחר כך ביטל' }];
    if (i.status === 'CONFIRMED' && i.attended === false && i.meal.status === 'HELD') return [{ ...base, type: 'SHABBAT_NO_SHOW', details: 'אישר הגעה ולא הגיע' }];
    return [];
  });
}

export const defaultTextSchema = z.object({ defaultText: z.string({ required_error: 'יש להזין נוסח' }).trim().min(1, 'יש להזין נוסח').max(1000, 'הנוסח ארוך מדי') });

/** ניהול נוסח ברירת המחדל: נשמר בתבנית "סעודת שבת: הזמנה" (אותה תבנית שבהגדרות ההודעות) */
export async function saveDefaultText(input: z.infer<typeof defaultTextSchema>) {
  const base = DEFAULT_TEMPLATES.find((t) => t.key === 'shabbat.invitation')!;
  await prisma.messageTemplate.upsert({ where: { key: base.key }, update: { body: input.defaultText }, create: { key: base.key, name: base.name, subject: base.subject, body: input.defaultText } });
  return mealMeta();
}

/** ההודעה שנשלחה למוזמן, כפי שנשמרה בתיבת היוצאות (הנוסח אחרי החלפת המשתנים, כולל הקישור האישי) */
export async function invitationMessage(invitationId: number) {
  const inv = await prisma.shabbatInvitation.findUnique({ where: { id: invitationId }, include: { member: true } });
  if (!inv) throw notFound('ההזמנה');
  const msg = await prisma.outboxMessage.findFirst({ where: { relatedType: 'SHABBAT_INVITATION', relatedId: invitationId }, orderBy: { id: 'desc' } });
  return {
    memberName: `${inv.member.firstName} ${inv.member.lastName}`, link: linkOf(inv.token),
    message: msg ? { body: msg.body, subject: msg.subject, channel: msg.channel, toAddress: msg.toAddress, status: msg.status, createdAt: msg.createdAt.toISOString(), error: msg.error } : null,
  };
}

/** נוסח ברירת המחדל של ההזמנה: התבנית שנערכה בהגדרות, ואם אין אז ברירת המחדל שבקוד */
export async function defaultInvitationText() {
  const tpl = await prisma.messageTemplate.findUnique({ where: { key: 'shabbat.invitation' } });
  return tpl?.body ?? DEFAULT_TEMPLATES.find((t) => t.key === 'shabbat.invitation')!.body;
}
