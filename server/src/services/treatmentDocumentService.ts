/**
 * הנתונים המשתנים של מסמכי השפ"ח: הסכם טיפול, הסכם הארכה חריגה וטופס ויתור סודיות.
 * הנוסח הקבוע נמצא במסך ההדפסה. ערך שאינו ידוע חוזר כ-null, ובמסמך נשאר קו למילוי ביד.
 * אין כאן חתימה או שליחה: מדפיסים (או שומרים כ-PDF), מחתימים מחוץ למערכת ומעלים את המסמך החתום.
 */
import { prisma } from '../db';
import { notFound } from '../errors';
import { toDateOnly, todayDateOnly } from '../lib/dates';

const fullName = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;

async function treatmentWithMember(id: number) {
  const t = await prisma.psychologicalTreatment.findUnique({ where: { id }, include: { member: true } });
  if (!t) throw notFound('תהליך השפ"ח');
  return t;
}

/** השתתפות החצר: עלות הפגישה פחות ההשתתפות העצמית. בלי עלות ידועה (למשל סמט לפני שיוך מטפל) אין מה לחשב */
const centerShare = (sessionCost: number | null, copay: number) =>
  sessionCost === null || sessionCost < copay ? null : Math.round((sessionCost - copay) * 100) / 100;

type Treatment = Awaited<ReturnType<typeof treatmentWithMember>>;

const common = (t: Treatment) => ({
  treatmentId: t.id,
  memberName: fullName(t.member),
  nationalId: t.member.nationalId,
  socialWorker: t.socialWorker,
});

export async function treatmentAgreement(id: number) {
  const t = await treatmentWithMember(id);
  return {
    ...common(t),
    date: todayDateOnly(),
    startDate: toDateOnly(t.startDate),
    copayPerSession: t.copayPerSession,
    centerPerSession: centerShare(t.sessionCost, t.copayPerSession),
    sessions: t.approvedSessions,
  };
}

export async function extensionAgreement(treatmentId: number, extensionId: number) {
  const t = await treatmentWithMember(treatmentId);
  const e = await prisma.treatmentExtension.findFirst({ where: { id: extensionId, treatmentId } });
  if (!e) throw notFound('ההארכה');
  return {
    ...common(t),
    date: toDateOnly(e.extensionDate)!,
    copayPerSession: e.copayPerSession,
    centerPerSession: centerShare(t.sessionCost, e.copayPerSession),
    sessions: e.additionalSessions,
  };
}

export async function waiverForm(intakeId: number) {
  const i = await prisma.treatmentIntake.findUnique({ where: { id: intakeId }, include: { member: true } });
  if (!i) throw notFound('האינטייק');
  return { intakeId: i.id, memberName: fullName(i.member), nationalId: i.member.nationalId, socialWorker: i.socialWorker };
}
