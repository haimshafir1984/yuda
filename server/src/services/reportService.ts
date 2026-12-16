/**
 * דוחות מערכת לפי האפיון: דוח פעילות / שירות ודוח חברים, עם בחירת תקופה וייצוא.
 * הדוחות מכילים מספרים בלבד, בלי פרטים אישיים. שורות של שירותים סוציאליים מוצגות רק למי שיש לו את האזור.
 * דוח המלגות לא נבנה: אין עדיין מודול מלגות.
 */
import { z } from 'zod';
import { currentUser } from '../auth/context';
import { Area, MATRIX } from '../auth/permissions';
import { prisma } from '../db';
import { AppError } from '../errors';
import { parseDateOnly } from '../lib/dates';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך בצורה YYYY-MM-DD').refine((v) => !Number.isNaN(Date.parse(v)), 'תאריך לא תקין');
export const reportQuerySchema = z.object({
  mode: z.enum(['month', 'year', 'range', 'all'], { errorMap: () => ({ message: 'תקופה לא תקינה' }) }).default('month'),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  from: day.optional(),
  to: day.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});
type Query = z.infer<typeof reportQuerySchema>;

export interface Period { from: Date | null; to: Date | null; label: string }

const bad = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });

export function periodOf(q: Query): Period {
  if (q.mode === 'all') return { from: null, to: null, label: 'מההתחלה' };
  if (q.mode === 'year') {
    if (!q.year) throw bad('year', 'יש לבחור שנה');
    return { from: parseDateOnly(`${q.year}-01-01`), to: parseDateOnly(`${q.year}-12-31`), label: `שנת ${q.year}` };
  }
  if (q.mode === 'month') {
    if (!q.year || !q.month) throw bad('month', 'יש לבחור חודש ושנה');
    const mm = String(q.month).padStart(2, '0');
    const last = new Date(Date.UTC(q.year, q.month, 0)).getUTCDate();
    return { from: parseDateOnly(`${q.year}-${mm}-01`), to: parseDateOnly(`${q.year}-${mm}-${last}`), label: `${mm}/${q.year}` };
  }
  if (!q.from || !q.to) throw bad('from', 'יש לבחור תאריך התחלה וסיום');
  if (q.from > q.to) throw bad('to', 'תאריך הסיום לפני תאריך ההתחלה');
  return { from: parseDateOnly(q.from), to: parseDateOnly(q.to), label: `${q.from} עד ${q.to}` };
}

const range = (p: Period) => ({ ...(p.from ? { gte: p.from } : {}), ...(p.to ? { lte: p.to } : {}) });

/** האם תקופה של רשומה (התחלה, סיום פתוח אפשרי) חופפת את תקופת הדוח */
const overlap = (field: string, endField: string, p: Period) => ({
  AND: [
    ...(p.to ? [{ [field]: { lte: p.to } }] : []),
    ...(p.from ? [{ OR: [{ [endField]: null }, { [endField]: { gte: p.from } }] }] : []),
  ],
});

/** רמת ההרשאה של מי שמבקש. בלי משתמש מזוהה (בדיקות) או כשההרשאות כבויות: הכל */
const levelOf = (area: Area) => {
  const u = currentUser();
  return !u || u.synthetic ? 3 : MATRIX[u.role][area];
};

export interface ReportRow { key: string; label: string; group: 'activity' | 'service'; units: number; registered: number | null; attended: number }

const WORKSHOP_STATUSES = ['PUBLISHED', 'ONGOING', 'FINISHED'];
const STARTED_TREATMENT = ['ACTIVE', 'ACTIVE_EXTENSION', 'PENDING_EXTENSION_SIGNATURE', 'PAUSED', 'FROZEN', 'FINISHED'];

function typeOf(w: { kind: string; activityType: string; isSocial: boolean; fixedType: string | null; seriesName: string | null }) {
  if (w.kind === 'WORKSHOP') return { key: 'WORKSHOP', label: 'סדנאות' };
  // סוציאלי קודם: שורות כאלה מסוננות לפי הרשאת העו"ס
  if (w.isSocial) return { key: 'SOCIAL', label: 'אירועים סוציאליים' };
  if (w.activityType === 'FIXED') return { key: `FIXED:${w.fixedType ?? ''}`, label: `אירוע קבוע: ${w.fixedType || 'לא צוין'}` };
  if (w.activityType === 'SERIES') return { key: `SERIES:${w.seriesName ?? ''}`, label: `תכנית סדרה: ${w.seriesName || 'לא צוין'}` };
  return { key: 'EVENT', label: 'אירועים' };
}

/** השתתפות בתקופה: שורות הדוח, ולכל סוג את קבוצת החברים שהשתתפו */
async function participation(p: Period) {
  const rows = new Map<string, ReportRow>();
  const attendedBy = new Map<string, Set<number>>();
  const add = (key: string, label: string, group: ReportRow['group'], units: number, registered: Set<number> | null, attended: Set<number>) => {
    rows.set(key, { key, label, group, units, registered: registered ? registered.size : null, attended: attended.size });
    attendedBy.set(key, attended);
  };

  if (levelOf('workshops') > 0) {
    const sessions = await prisma.workshopSession.findMany({
      where: { date: range(p), workshop: { isInternal: false, status: { in: WORKSHOP_STATUSES } } },
      select: { id: true, workshop: { select: { id: true, kind: true, activityType: true, isSocial: true, fixedType: true, seriesName: true, attendanceRequired: true } } },
    });
    const social = levelOf('socialWork') > 0;
    const groups = new Map<string, { label: string; workshops: Map<number, boolean>; sessionIds: number[] }>();
    for (const s of sessions) {
      const t = typeOf(s.workshop);
      if (t.key === 'SOCIAL' && !social) continue;
      const g = groups.get(t.key) ?? { label: t.label, workshops: new Map<number, boolean>(), sessionIds: [] as number[] };
      g.workshops.set(s.workshop.id, s.workshop.attendanceRequired);
      g.sessionIds.push(s.id);
      groups.set(t.key, g);
    }
    for (const [key, g] of groups) {
      const ids = [...g.workshops.keys()];
      const regs = await prisma.registration.findMany({ where: { workshopId: { in: ids }, status: 'ACTIVE' }, select: { memberId: true, workshopId: true } });
      const marked = await prisma.attendance.findMany({
        where: { status: 'PRESENT', sessionId: { in: g.sessionIds }, registration: { status: 'ACTIVE' } },
        select: { registration: { select: { memberId: true } } },
      });
      const registered = new Set(regs.map((r) => r.memberId));
      const attended = new Set(marked.map((a) => a.registration.memberId));
      // פעילות בלי בדיקת נוכחות: כל הנרשמים נחשבים כמשתתפים
      for (const r of regs) if (g.workshops.get(r.workshopId) === false) attended.add(r.memberId);
      add(key, g.label, 'activity', ids.length, registered, attended);
    }
  }

  const service = async (area: Area, key: string, label: string, find: () => Promise<{ memberId: number }[]>) => {
    if (levelOf(area) < 1) return;
    const found = await find();
    add(key, label, 'service', found.length, null, new Set(found.map((f) => f.memberId)));
  };
  await service('treatments', 'TREATMENT', 'ליווי טיפול פסיכולוגי (שפ"ח)', () =>
    prisma.psychologicalTreatment.findMany({ where: { status: { in: STARTED_TREATMENT }, ...overlap('startDate', 'endDate', p) }, select: { memberId: true } }));
  await service('family', 'MEDIATION', 'גישור משפחתי', () => prisma.mediationCase.findMany({ where: overlap('startDate', 'endDate', p), select: { memberId: true } }));
  await service('socialWork', 'CONSULTATION', 'ייעוץ קצר', () => prisma.consultation.findMany({ where: overlap('startDate', 'endDate', p), select: { memberId: true } }));
  await service('socialWork', 'PLAN', 'תכנית אישית', () =>
    prisma.personalPlan.findMany({ where: { status: { in: ['ACTIVE', 'FINISHED'] }, startedAt: { not: null }, ...overlap('startedAt', 'endedAt', p) }, select: { memberId: true } }));
  return { rows: [...rows.values()], attendedBy };
}

export async function activityReport(q: Query) {
  const p = periodOf(q);
  const { rows } = await participation(p);
  return { period: p.label, rows };
}

const IN_PROCESS = ['NEW', 'AWAITING_CLARIFICATION', 'INVITED_GROUP', 'AWAITING_PERSONAL', 'AIR'];

export async function membersReport(q: Query) {
  const p = periodOf(q);
  const { rows, attendedBy } = await participation(p);
  const everyone = new Set<number>();
  for (const s of attendedBy.values()) for (const id of s) everyone.add(id);
  const [currentMembers, newInPeriod, candidatesInProcess] = await Promise.all([
    prisma.member.count({ where: { status: 'ACTIVE' } }),
    prisma.member.count({ where: { joinDate: range(p) } }),
    levelOf('intake') > 0 ? prisma.candidate.count({ where: { status: { in: IN_PROCESS } } }) : Promise.resolve(null),
  ]);
  return {
    period: p.label,
    currentMembers,
    activeInPeriod: everyone.size,
    activeByType: rows.map((r) => ({ key: r.key, label: r.label, members: r.attended })),
    newInPeriod,
    candidatesInProcess,
  };
}

// ---------- ייצוא ל-CSV שנפתח באקסל ----------

const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const csv = (lines: unknown[][]) => `﻿${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;

export async function activityCsv(q: Query) {
  const r = await activityReport(q);
  return csv([
    ['תקופה', r.period],
    ['סוג פעילות או שירות', 'סוג', 'יחידות', 'נרשמו', 'משתתפים בפועל'],
    ...r.rows.map((x) => [x.label, x.group === 'activity' ? 'פעילות' : 'שירות', x.units, x.registered ?? '', x.attended]),
  ]);
}

export async function membersCsv(q: Query) {
  const r = await membersReport(q);
  return csv([
    ['תקופה', r.period],
    ['חברים בחצר כרגע', r.currentMembers],
    ['חברים שהיו פעילים בתקופה', r.activeInPeriod],
    ...r.activeByType.map((x) => [`  מתוכם: ${x.label}`, x.members]),
    ['חברים חדשים שהתקבלו בתקופה', r.newInPeriod],
    ['אנשים בתהליכי קבלה כרגע', r.candidatesInProcess ?? ''],
  ]);
}
