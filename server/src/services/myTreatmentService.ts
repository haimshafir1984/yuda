/**
 * "הטיפול שלי": מה שהמטופל רואה על הטיפול שלו בדף "החצר שלי". לפי האפיון מוצג רק אחרי הזדהות כפולה (קוד חד-פעמי).
 * מוצגות פגישות מדוחות מאושרים בלבד (כמו בכרטיס), בלי תעריף המטפל, בלי הערות המטפל ובלי תיעוד העו"סית.
 */
import { prisma } from '../db';
import { toDateOnly } from '../lib/dates';
import { FEEDBACK_KINDS, FeedbackKind } from './treatmentFeedbackService';
import { monthLabel, treatmentDto } from './treatmentService';

export const MY_TREATMENT_STATUS: Record<string, string> = {
  PENDING_THERAPIST: 'ממתין להתאמת מטפל',
  PENDING_CONTRACT: 'ממתין לחתימה על החוזה',
  ACTIVE: 'פעיל',
  ACTIVE_EXTENSION: 'פעיל (בהארכה)',
  PAUSED: 'מושהה',
  FROZEN: 'בהקפאה',
  FINISHED: 'הסתיים',
};

const money = (n: number) => Math.round(n * 100) / 100;

export async function myTreatments(memberId: number) {
  const rows = await prisma.psychologicalTreatment.findMany({
    where: { memberId },
    include: {
      member: { select: { id: true, firstName: true, lastName: true } },
      currentTherapist: true,
      extensions: true,
      monthlyReports: { where: { status: 'APPROVED' }, include: { therapist: true }, orderBy: [{ year: 'desc' }, { month: 'desc' }] },
      feedbacks: { orderBy: { sentAt: 'desc' } },
    },
    orderBy: { id: 'desc' },
  });
  return rows.map((t) => {
    const d = treatmentDto(t);
    const months = t.monthlyReports.map((r) => ({ label: monthLabel(r.year, r.month), sessionsHeld: r.sessionsHeld, therapistName: r.therapist.fullName }));
    const payments = t.monthlyReports
      .map((r) => ({ label: monthLabel(r.year, r.month), amount: money((r.sessionsHeld + r.paidCancellations) * r.copayPerSession), paid: r.copayPaymentStatus === 'PAID' }))
      .filter((p) => p.amount > 0);
    return {
      id: t.id,
      status: t.status,
      statusLabel: MY_TREATMENT_STATUS[t.status] ?? t.status,
      startDate: d.startDate,
      endDate: d.endDate,
      therapist: t.currentTherapist ? { name: t.currentTherapist.fullName, phone: t.currentTherapist.phone } : null,
      socialWorker: t.socialWorker,
      approvedSessions: d.approvedSessions,
      heldSessions: d.heldSessions,
      remainingSessions: d.remainingSessions,
      months,
      copay: { perSession: t.copayPerSession, payments, totalPaid: money(payments.filter((p) => p.paid).reduce((s, p) => s + p.amount, 0)) },
      feedbacks: t.feedbacks.map((f) => ({
        kind: f.kind,
        label: FEEDBACK_KINDS[f.kind as FeedbackKind] ?? f.kind,
        sentAt: toDateOnly(f.sentAt),
        submittedAt: toDateOnly(f.submittedAt),
        link: f.submittedAt ? null : `/treatment-feedback/${f.token}`,
      })),
    };
  });
}
