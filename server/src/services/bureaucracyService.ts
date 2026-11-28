/**
 * הפנינג בירוקרטיה: פניות "סיוע בירוקרטי" שמצטברות עד לערב, וסימון התוצאה של כל פנייה אחריו.
 * ההזמנה לחברים נשלחת לפי האפיון מחוץ למערכת. טופס הפנייה מהאתר ממתין לחיבור לאתר.
 */
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly, toDateOnly } from '../lib/dates';

export const OUTCOMES = {
  HANDLED_AT_HAPPENING: 'טופלה בהפנינג בירוקרטיה',
  IN_PROGRESS: 'בתהליך',
  MOVED_TO_CONSULTATION: 'עבר לפגישת ייעוץ אישית',
  NOT_RELEVANT: 'לא רלוונטי',
} as const;
type Outcome = keyof typeof OUTCOMES;

/** סטטוס הפנייה שנגזר מהתוצאה. "בתהליך" נשאר פתוח */
const STATUS_OF: Record<Outcome, string> = { HANDLED_AT_HAPPENING: 'HANDLED', IN_PROGRESS: 'IN_PROGRESS', MOVED_TO_CONSULTATION: 'HANDLED', NOT_RELEVANT: 'CLOSED' };
const CLOSED_STATUSES = ['HANDLED', 'REJECTED', 'CLOSED'];
const THRESHOLD_KEY = 'bureaucracy.threshold';

export const outcomeSchema = z.object({
  outcome: z.enum(['HANDLED_AT_HAPPENING', 'IN_PROGRESS', 'MOVED_TO_CONSULTATION', 'NOT_RELEVANT'], { errorMap: () => ({ message: 'יש לבחור תוצאה' }) }),
  happeningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').nullish(),
});
export const thresholdSchema = z.object({ threshold: z.number().int().min(1).max(1000).nullable() });

async function threshold() {
  const row = await prisma.appSetting.findUnique({ where: { key: THRESHOLD_KEY } });
  return row?.value ? Number(row.value) : null;
}

export async function setThreshold(value: number | null) {
  const stored = value === null ? '' : String(value);
  await prisma.appSetting.upsert({ where: { key: THRESHOLD_KEY }, create: { key: THRESHOLD_KEY, value: stored }, update: { value: stored } });
  return { threshold: value };
}

/** תאריכי ההפנינג שכבר התקיימו או מתוכננים, לפי פעילויות מסוג "הפנינג בירוקרטיה" */
async function happenings() {
  const rows = await prisma.workshop.findMany({ where: { activityType: 'SOCIAL', socialType: 'BUREAUCRACY_HAPPENING', status: { not: 'CANCELLED' } }, include: { sessions: true } });
  return rows
    .flatMap((w) => w.sessions.map((s) => ({ workshopId: w.id, name: w.name, date: toDateOnly(s.date)! })))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function board() {
  const [requests, open, dates, limit] = await Promise.all([
    prisma.serviceRequest.findMany({ where: { type: 'BUREAUCRATIC' }, include: { member: { select: { firstName: true, lastName: true, phone: true } } }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }] }),
    prisma.serviceRequest.groupBy({ by: ['type'], where: { status: { notIn: CLOSED_STATUSES } }, _count: true }),
    happenings(),
    threshold(),
  ]);
  const lastDate = dates.find((h) => h.date <= todayDateOnly())?.date ?? null;
  const items = requests.map((r) => {
    const openedAt = toDateOnly(r.openedAt)!;
    return {
      id: r.id, memberId: r.memberId, memberName: `${r.member.firstName} ${r.member.lastName}`, phone: r.member.phone, subject: r.subject, description: r.description,
      openedAt, status: r.status, outcome: r.happeningOutcome, happeningDate: r.happeningDate,
      open: !CLOSED_STATUSES.includes(r.status),
      sinceLastHappening: !lastDate || openedAt > lastDate,
    };
  });
  const openCount = items.filter((i) => i.open).length;
  return {
    outcomes: OUTCOMES,
    items,
    openCount,
    threshold: limit,
    overThreshold: limit !== null && openCount >= limit,
    lastHappening: lastDate,
    happenings: dates,
    openByType: Object.fromEntries(open.map((o) => [o.type, o._count])),
  };
}

export async function setOutcome(requestId: number, input: z.infer<typeof outcomeSchema>) {
  const r = await prisma.serviceRequest.findUnique({ where: { id: requestId } });
  if (!r) throw notFound('הפנייה');
  if (r.type !== 'BUREAUCRATIC') throw new AppError(409, 'NOT_BUREAUCRATIC', 'הפעולה מיועדת לפניות סיוע בירוקרטי');
  if (input.outcome === 'HANDLED_AT_HAPPENING' && !input.happeningDate)
    throw new AppError(400, 'VALIDATION', 'יש לבחור את תאריך ההפנינג', { fields: { happeningDate: 'שדה חובה' } });
  const date = input.outcome === 'HANDLED_AT_HAPPENING' ? input.happeningDate! : null;
  const status = STATUS_OF[input.outcome];
  const label = OUTCOMES[input.outcome] + (date ? ` ${date.split('-').reverse().join('.')}` : '');
  await prisma.$transaction([
    prisma.serviceRequest.update({ where: { id: requestId }, data: { happeningOutcome: input.outcome, happeningDate: date, status } }),
    prisma.serviceRequestEvent.create({ data: { requestId, type: 'STATUS_CHANGE', description: `הפנינג בירוקרטיה: ${label}`, fromStatus: r.status, toStatus: status, performedBy: currentActorName() } }),
  ]);
  return board();
}
