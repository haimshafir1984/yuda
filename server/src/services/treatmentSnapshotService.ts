/** דוח תמונת מצב חודשי של השפ"ח, כולל ייצוא ל-CSV שנפתח באקסל */
import { prisma } from '../db';
import { monthLabel } from './treatmentService';
import { FEEDBACK_KINDS, FeedbackKind } from './treatmentFeedbackService';

const STATUS_LABEL: Record<string, string> = { ACTIVE: 'פעיל', ACTIVE_EXTENSION: 'פעיל (הארכה)', FINISHED: 'הסתיים', PAUSED: 'מושהה', FROZEN: 'בהקפאה' };
/** סדר התצוגה לפי האפיון: פעילים, שהסתיימו בחודש הדוח, מושהים, בהקפאה */
const ORDER: Record<string, number> = { ACTIVE: 0, ACTIVE_EXTENSION: 0, FINISHED: 1, PAUSED: 2, FROZEN: 3 };
const MANUAL_ACTIONS = ['PAUSE', 'RESUME', 'FREEZE', 'UNFREEZE', 'FINISH', 'THERAPIST_CHANGE', 'EXTENSION', 'NOTE'];

export const SNAPSHOT_COLUMNS = [
  ['id', 'מספר שפ"ח'], ['member', 'המטופל'], ['therapist', 'המטפל'], ['heldInMonth', 'פגישות בחודש הדוח'], ['heldTotal', 'פגישות עד היום'],
  ['approved', 'פגישות שאושרו'], ['usage', 'אחוז ניצול'], ['status', 'סטטוס'], ['actions', 'פעולות יזומות בחודש'], ['exceptions', 'חריגות בחודש'],
  ['therapistNote', 'הודעת המטפל'], ['feedback', 'משוב מטופל'],
] as const;

export async function snapshot(year: number, month: number) {
  const from = new Date(year, month - 1, 1);
  const to = new Date(year, month, 1);
  const inMonth = (d: Date | null) => !!d && d >= from && d < to;
  const rows = await prisma.psychologicalTreatment.findMany({
    where: { status: { in: Object.keys(ORDER) } },
    include: { member: true, currentTherapist: true, extensions: true, monthlyReports: { where: { status: 'APPROVED' } }, events: true, feedbacks: true },
  });
  const items = rows
    // טיפול שהסתיים מופיע רק בחודש שבו הסתיים
    .filter((t) => t.status !== 'FINISHED' || inMonth(t.endDate))
    .map((t) => {
      const approved = t.approvedSessions + t.extensions.filter((e) => e.signedAt).reduce((s, e) => s + e.additionalSessions, 0);
      const heldTotal = t.monthlyReports.reduce((s, r) => s + r.sessionsHeld, 0);
      const ofMonth = t.monthlyReports.filter((r) => r.year === year && r.month === month);
      const events = t.events.filter((e) => inMonth(e.date));
      return {
        id: t.id,
        member: `${t.member.firstName} ${t.member.lastName}`,
        therapist: t.currentTherapist?.fullName ?? '',
        heldInMonth: ofMonth.reduce((s, r) => s + r.sessionsHeld, 0),
        heldTotal,
        approved,
        usage: approved ? `${Math.round((heldTotal / approved) * 100)}%` : '',
        status: STATUS_LABEL[t.status],
        statusKey: t.status,
        actions: events.filter((e) => MANUAL_ACTIONS.includes(e.type) && !e.exceptionKind).map((e) => e.description).join('; '),
        exceptions: events.filter((e) => e.exceptionKind).map((e) => e.description).join('; '),
        therapistNote: ofMonth.map((r) => r.notes).filter(Boolean).join('; '),
        feedback: t.feedbacks.filter((f) => inMonth(f.submittedAt)).map((f) => `התקבל ${FEEDBACK_KINDS[f.kind as FeedbackKind]}`).join('; '),
      };
    })
    .sort((a, b) => ORDER[a.statusKey] - ORDER[b.statusKey] || a.member.localeCompare(b.member, 'he'));
  return { year, month, title: monthLabel(year, month), columns: SNAPSHOT_COLUMNS.map(([key, label]) => ({ key, label })), items };
}

/** תא שמתחיל בתו של נוסחה מקבל גרש, כדי שאקסל לא יריץ אותו */
const cell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function snapshotCsv(year: number, month: number) {
  const data = await snapshot(year, month);
  const lines = [data.columns.map((c) => cell(c.label)).join(',')];
  for (const row of data.items) lines.push(data.columns.map((c) => cell(row[c.key])).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}
