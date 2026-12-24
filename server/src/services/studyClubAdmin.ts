/**
 * ניהול המועדון: בדיקת סוף שנה (באפיון 10.09) ושליחת מייל לחברי המועדון.
 * הבדיקה כבויה עד שמגדירים תאריך בהגדרות הנקודות (`yearEndDay`).
 */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { crmUrl } from '../lib/crmLinks';
import { addDays } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { sendManual } from '../messaging/manualSend';
import { registerTickHook } from '../messaging/scheduler';
import { getSettings, localDay } from './studyPointsService';
import { clubOverview, MIN_SERIES_PER_YEAR, REMOVAL_GRACE_DAYS, seriesInYear } from './studyService';

const fmt = (d: string) => d.split('-').reverse().join('/');

/**
 * בתאריך הבדיקה: מי שלא השתתף בשתי סדרות השנה מקבל הודעה, ויש לו שבוע לדבר עם מנהל.
 * אחרי השבוע, אם עדיין לא עמד בתנאי ולא סומן "ממשיך", הוא מוסר מהמועדון ומקבל הודעה.
 * חבר שהצטרף אחרי תאריך הבדיקה לא נבדק השנה.
 */
export async function runClubYearEnd(now: Date = new Date()) {
  const { yearEndDay } = await getSettings();
  const result = { notified: 0, removed: 0 };
  if (!yearEndDay) return result;
  const today = localDay(now);
  const year = Number(today.slice(0, 4));
  const checkDay = `${year}-${yearEndDay}`;
  if (today < checkDay) return result;
  const counts = await seriesInYear(year);
  const members = await prisma.studyClubMember.findMany({ where: { status: 'ACTIVE' } });
  for (const m of members) {
    if (m.keepYear === year || (counts.get(m.memberId) ?? 0) >= MIN_SERIES_PER_YEAR) continue;
    if (m.removalNoticeYear === year && m.removalNoticeAt) {
      if (today < addDays(localDay(m.removalNoticeAt), REMOVAL_GRACE_DAYS)) continue;
      await prisma.studyClubMember.update({ where: { id: m.id }, data: { status: 'INACTIVE', leftAt: today } });
      await sendToMember({ memberId: m.memberId, templateKey: 'study.club.removed', vars: { שנה: String(year) } });
      result.removed += 1;
    } else if (m.joinedAt < checkDay) {
      await prisma.studyClubMember.update({ where: { id: m.id }, data: { removalNoticeAt: now, removalNoticeYear: year } });
      await sendToMember({ memberId: m.memberId, templateKey: 'study.club.removalNotice', vars: { שנה: String(year), תאריך: fmt(addDays(today, REMOVAL_GRACE_DAYS)) } });
      result.notified += 1;
    }
  }
  return result;
}

registerTickHook(async (now) => {
  if (now.getHours() < 8) return; // לא שולחים בלילה
  await runClubYearEnd(now);
});

/** המנהל מסמן שהחבר ממשיך במועדון למרות שלא עמד בתנאי: מבטל את ההסרה השנה */
export async function keepInClub(id: number) {
  const m = await prisma.studyClubMember.findUnique({ where: { id } });
  if (!m) throw notFound('חבר המועדון');
  if (m.status !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', 'החבר כבר לא פעיל במועדון');
  await prisma.studyClubMember.update({ where: { id }, data: { keepYear: new Date().getFullYear(), removalNoticeAt: null, removalNoticeYear: null } });
  return clubOverview();
}

export const broadcastSchema = z.object({
  subject: z.string().trim().min(1, 'יש להזין כותרת').max(200),
  text: z.string().trim().min(1, 'יש להזין נוסח').max(1000),
  url: z.string().trim().max(500).nullish().transform((v) => v || null).refine((v) => !v || /^https?:\/\//.test(v), 'כתובת שמתחילה ב-http'),
});

/** "שלח מייל לחברים": הנוסח החופשי, ואוטומטית כמה סדרות החבר עשה השנה, תזכורת לשתי סדרות וקישור לדף האישי */
export async function broadcastToClub(input: z.infer<typeof broadcastSchema>) {
  const year = new Date().getFullYear();
  const [members, counts] = await Promise.all([prisma.studyClubMember.findMany({ where: { status: 'ACTIVE' }, orderBy: { id: 'asc' } }), seriesInYear(year)]);
  let sent = 0;
  let skipped = 0;
  for (const m of members) {
    const n = counts.get(m.memberId) ?? 0;
    const lines = [
      'שלום {{שם}},',
      ...(input.url ? [`לסדרות החדשות: ${input.url}`] : []),
      input.text,
      `צא ולמד שלי: ${crmUrl('/my-events')}`,
      `ב-${year} השתתפת ב-${n} סדרות.${n < MIN_SERIES_PER_YEAR ? ` כדי להישאר במועדון צריך להשתתף בשתי סדרות בשנה.` : ''}`,
      'החצר של יודה',
    ];
    const r = await sendManual({ memberIds: [m.memberId], subject: input.subject, body: lines.join('\n'), vars: {} });
    sent += r.sent;
    skipped += r.skipped;
  }
  await prisma.studyClubMail.create({ data: { kind: 'BROADCAST', subject: input.subject, text: input.text, sentCount: sent, totalCount: members.length } });
  return { sent, skipped, total: members.length };
}

/** לשונית "מיילים לחברי המועדון": מה נשלח בעבר, ונוסח הסיכום החודשי האוטומטי */
export async function clubMails() {
  const [mails, template, resetTpl] = await Promise.all([
    prisma.studyClubMail.findMany({ orderBy: { id: 'desc' }, take: 100 }),
    prisma.messageTemplate.findFirst({ where: { key: 'study.points.summary' } }),
    prisma.messageTemplate.findFirst({ where: { key: 'study.points.reset' } }),
  ]);
  return {
    mails: mails.map((m) => ({ id: m.id, kind: m.kind, subject: m.subject, text: m.text, sentCount: m.sentCount, totalCount: m.totalCount, createdAt: m.createdAt.toISOString() })),
    monthlyTemplate: template ? { subject: template.subject ?? null, body: template.body } : null,
    resetTemplate: resetTpl ? { subject: resetTpl.subject ?? null, body: resetTpl.body } : null,
  };
}
