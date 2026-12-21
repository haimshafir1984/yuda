/**
 * נקודות צא ולמד. היתרה לא נשמרת אלא מחושבת מהנוכחות ומהבונוסים, כך שתיקון נוכחות מתקן גם את הנקודות.
 * איפוס שנתי: נספר רק מה שנצבר מאז תאריך האיפוס האחרון.
 */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError } from '../errors';
import { addDays, parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { registerTickHook } from '../messaging/scheduler';

export const POINTS = { attendance: 10, onTime: 5, backOnTime: 5, launch: 50, bonusMin: 15, bonusMax: 25 };
/** מפתח צבירת הנקודות, לתצוגה בלשונית "נקודות" */
export const pointsKey = () => ({
  perAction: [
    { label: 'נוכחות במפגש', points: POINTS.attendance }, { label: 'הגעה בזמן', points: POINTS.onTime }, { label: 'חזרה בזמן מההפסקה', points: POINTS.backOnTime },
    { label: 'הצטרפות למועדון בתקופת ההשקה (פעם אחת)', points: POINTS.launch },
  ],
  bonus: { min: POINTS.bonusMin, max: POINTS.bonusMax },
  completion: [{ sessions: 'עד 4 מפגשים', points: 20 }, { sessions: '5 מפגשים', points: 25 }, { sessions: '6 מפגשים ומעלה', points: 30 }],
});
export const completionPoints = (sessions: number) => (sessions <= 4 ? 20 : sessions === 5 ? 25 : 30);

export type PointKind = 'ATTENDANCE' | 'ON_TIME' | 'BACK_ON_TIME' | 'COMPLETION' | 'BONUS' | 'LAUNCH';
export const pointLabel: Record<PointKind, string> = {
  ATTENDANCE: 'נוכחות במפגשים', ON_TIME: 'הגעה בזמן', BACK_ON_TIME: 'חזרה בזמן מההפסקה', COMPLETION: 'בונוס סיום סדרה מלאה', BONUS: 'בונוס מעורבות', LAUNCH: 'הטבת הצטרפות למועדון',
};
export interface PointItem { date: string; kind: PointKind; points: number; seriesId: number | null; series: string | null }

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').nullable();
export const settingsSchema = z.object({
  launchStart: dateField,
  launchEnd: dateField,
  resetDay: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'יום וחודש בצורה MM-DD').nullable(),
  /** בדיקת סוף שנה במועדון (באפיון 10.09). בלי תאריך הבדיקה כבויה */
  yearEndDay: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'יום וחודש בצורה MM-DD').nullish().transform((v) => v ?? null),
});
export type PointSettings = z.infer<typeof settingsSchema>;
const KEY = 'study.points';

export async function getSettings(): Promise<PointSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  const empty = { launchStart: null, launchEnd: null, resetDay: null, yearEndDay: null };
  return row ? { ...empty, ...JSON.parse(row.value) } : empty;
}

export async function saveSettings(input: PointSettings) {
  if ((input.launchStart === null) !== (input.launchEnd === null) || (input.launchStart && input.launchStart > input.launchEnd!)) {
    throw new AppError(400, 'VALIDATION', 'תקופת ההשקה צריכה תאריך התחלה ותאריך סיום, בסדר הנכון', { fields: { launchEnd: 'תאריך לא תקין' } });
  }
  const value = JSON.stringify(input);
  await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return getSettings();
}

/** האיפוס האחרון שכבר עבר (כולל היום), או null כשלא הוגדר תאריך */
export function lastReset(resetDay: string | null, today = todayDateOnly()): string | null {
  if (!resetDay) return null;
  const thisYear = `${today.slice(0, 4)}-${resetDay}`;
  return thisYear <= today ? thisYear : `${Number(today.slice(0, 4)) - 1}-${resetDay}`;
}

/** כל הצבירה של החברים, בלי סינון איפוס */
export async function earned(memberIds?: number[]): Promise<Map<number, PointItem[]>> {
  const memberId = memberIds ? { in: memberIds } : undefined;
  const [regs, launches] = await Promise.all([
    prisma.studySeriesRegistration.findMany({
      where: { status: { in: ['APPROVED', 'LEFT'] }, memberId },
      include: { series: { include: { sessions: { orderBy: { date: 'asc' } } } }, attendance: { include: { session: true } } },
    }),
    prisma.studyClubMember.findMany({ where: { launchBonusDate: { not: null }, memberId } }),
  ]);
  const out = new Map<number, PointItem[]>();
  const add = (id: number, item: PointItem) => (out.get(id) ?? out.set(id, []).get(id)!).push(item);
  for (const l of launches) add(l.memberId, { date: l.launchBonusDate!, kind: 'LAUNCH', points: POINTS.launch, seriesId: null, series: null });
  for (const r of regs) {
    const base = { seriesId: r.seriesId, series: r.series.name };
    const attended = r.attendance.filter((a) => a.session.held);
    for (const a of attended) {
      const date = a.session.date;
      add(r.memberId, { ...base, date, kind: 'ATTENDANCE', points: POINTS.attendance });
      if (a.onTime) add(r.memberId, { ...base, date, kind: 'ON_TIME', points: POINTS.onTime });
      if (a.backOnTime) add(r.memberId, { ...base, date, kind: 'BACK_ON_TIME', points: POINTS.backOnTime });
    }
    if (r.bonusPoints) add(r.memberId, { ...base, date: r.bonusDate!, kind: 'BONUS', points: r.bonusPoints });
    const s = r.series;
    const held = s.sessions.filter((x) => x.held);
    const perfect = r.status === 'APPROVED' && s.pointsClosedAt && held.length > 0 && s.sessions.every((x) => x.held !== null)
      && held.every((x) => attended.some((a) => a.sessionId === x.id && a.onTime && a.backOnTime));
    if (perfect) add(r.memberId, { ...base, date: held.at(-1)!.date, kind: 'COMPLETION', points: completionPoints(held.length) });
  }
  return out;
}

const sum = (items: PointItem[]) => items.reduce((n, i) => n + i.points, 0);

/** נקודות שהומרו לשוברים מאז האיפוס. ביטול מחזיר אותן */
async function spent(since: string | null, memberIds?: number[]) {
  const rows = await prisma.studyVoucherIssue.findMany({ where: { status: { not: 'CANCELLED' }, memberId: memberIds ? { in: memberIds } : undefined, ...(since ? { date: { gte: since } } : {}) }, include: { voucher: { select: { name: true } } }, orderBy: { id: 'desc' } });
  return rows;
}

/** היתרה: מה שנצבר מאז האיפוס האחרון, פחות מה שהומר */
export async function balances(memberIds?: number[]) {
  const since = lastReset((await getSettings()).resetDay);
  const [all, used] = await Promise.all([earned(memberIds), spent(since, memberIds)]);
  const out = new Map([...all].map(([id, items]) => [id, sum(items.filter((i) => !since || i.date >= since))]));
  for (const u of used) out.set(u.memberId, (out.get(u.memberId) ?? 0) - u.points);
  return out;
}

export async function memberPoints(memberId: number) {
  const since = lastReset((await getSettings()).resetDay);
  const items = ((await earned([memberId])).get(memberId) ?? []).filter((i) => !since || i.date >= since).sort((a, b) => b.date.localeCompare(a.date));
  const used = await spent(since, [memberId]);
  return {
    since,
    balance: sum(items) - used.reduce((n, u) => n + u.points, 0),
    items: items.map((i) => ({ ...i, label: pointLabel[i.kind] })),
    vouchers: used.map((u) => ({ id: u.id, name: u.voucher.name, date: u.date, points: u.points, status: u.status })),
  };
}

/** הטבת הצטרפות: המועמדות הוגשה בתקופת ההשקה ואושרה, ועוד לא ניתנה לחבר אף פעם */
export async function grantLaunchBonus(memberId: number, submittedAt: Date) {
  const s = await getSettings();
  const day = localDay(submittedAt);
  if (!s.launchStart || !s.launchEnd || day < s.launchStart || day > s.launchEnd) return;
  const done = await prisma.studyClubMember.updateMany({ where: { memberId, launchBonusDate: null }, data: { launchBonusDate: todayDateOnly() } });
  if (done.count) await sendToMember({ memberId, templateKey: 'study.points.launch', vars: { נקודות: String(POINTS.launch) } });
}

/** התאריך לפי שעון מקומי */
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const HEB_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** מסמן שהדוור התקופתי רץ. false: כבר רץ, ולא שולחים שוב */
async function once(key: string) {
  try {
    await prisma.appSetting.create({ data: { key, value: todayDateOnly() } });
    return true;
  } catch {
    return false;
  }
}

/** ב-1 לחודש: סיכום לכל חבר מועדון שהשתתף בחודש הקודם בסדרה */
export async function sendMonthlySummaries(today = todayDateOnly()) {
  const month = today.slice(0, 7);
  const prev = addDays(`${month}-01`, -1).slice(0, 7);
  if (!(await once(`study.summary.${month}`))) return 0;
  const club = await prisma.studyClubMember.findMany({ where: { status: 'ACTIVE' } });
  const ids = club.map((c) => c.memberId);
  const [all, total] = await Promise.all([earned(ids), balances(ids)]);
  let sent = 0;
  for (const memberId of ids) {
    const items = (all.get(memberId) ?? []).filter((i) => i.date.startsWith(prev) && i.kind !== 'LAUNCH');
    if (!items.some((i) => i.kind === 'ATTENDANCE')) continue;
    const series = [...new Set(items.map((i) => i.series))].join(', ');
    // רק שורות של נקודות שנצברו
    const lines = (Object.keys(pointLabel) as PointKind[])
      .map((k) => ({ k, n: items.filter((i) => i.kind === k).reduce((n, i) => n + i.points, 0) }))
      .filter((x) => x.n)
      .map((x) => `${x.n} נקודות על ${pointLabel[x.k]}`);
    const next = await prisma.studySeriesSession.findMany({
      where: { date: { startsWith: month, gte: today }, series: { registrations: { some: { memberId, status: 'APPROVED' } } } },
      include: { series: true },
      orderBy: { date: 'asc' },
    });
    const ahead = next.length
      ? `בחודש ${HEB_MONTHS[Number(month.slice(5)) - 1]} מצפים לך עוד ${next.length} מפגשים של ${next[0].series.name}, בימי ${DAYS[parseDateOnly(next[0].date).getUTCDay()]}${next[0].startTime ? ` בשעות ${next[0].startTime}${next[0].endTime ? ` עד ${next[0].endTime}` : ''}` : ''}.`
      : '';
    await sendToMember({
      memberId, templateKey: 'study.points.summary',
      vars: { חודש: HEB_MONTHS[Number(prev.slice(5)) - 1], סדרה: series, פירוט: lines.join('\n'), יתרה: String(total.get(memberId) ?? 0), המשך: ahead },
    });
    sent++;
  }
  await prisma.studyClubMail.create({ data: { kind: 'MONTHLY', subject: 'סיכום חודשי', text: null, sentCount: sent, totalCount: ids.length } });
  return sent;
}

/** חודש לפני האיפוס: תזכורת למי שיש לו נקודות שלא נוצלו */
export async function sendResetReminders(today = todayDateOnly()) {
  const { resetDay } = await getSettings();
  if (!resetDay) return 0;
  const year = Number(today.slice(0, 4));
  const next = [`${year}-${resetDay}`, `${year + 1}-${resetDay}`].find((d) => d > today)!;
  const d = parseDateOnly(next);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const from = toDateOnly(d)!;
  if (today < from || today > addDays(from, 3) || !(await once(`study.reset-reminder.${next}`))) return 0;
  const withPoints = [...(await balances())].filter(([, n]) => n > 0);
  for (const [memberId, n] of withPoints) await sendToMember({ memberId, templateKey: 'study.points.reset', vars: { נקודות: String(n), תאריך: next.split('-').reverse().join('/') } });
  return withPoints.length;
}

registerTickHook(async (now) => {
  if (now.getHours() < 8) return; // לא שולחים בלילה
  const today = localDay(now);
  if (Number(today.slice(8)) <= 3) await sendMonthlySummaries(today);
  await sendResetReminders(today);
});
