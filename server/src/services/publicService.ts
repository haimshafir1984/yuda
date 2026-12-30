import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { toDateOnly } from '../lib/dates';
import { normalizePhone } from '../lib/phone';
import { FAMILY_CHOICES, FamilyChoice } from './familyService';
import { AnswerInput, assertCanRegister, registerMember } from './registrationService';
import { joinWaitlist, waitlistOpen } from './waitlistService';
import { uploadAnswerFile } from './registrationFiles';
import { assertNotRestricted } from './registrationService';
import { workshopSettings } from './workshopSettings';

/**
 * דף הרישום הציבורי הוא הדגמה בלבד: הזדהות לפי טלפון אינה אימות זהות.
 * לפי מסמך הדרישות מוצגת הודעה ייעודית לכל סיבת דחייה, אך ללא פרטים אישיים:
 * ההודעה אינה כוללת גיל, נתוני כרטיס או הסיבה הפנימית של הגבלה.
 */
export const DEFAULT_MESSAGES = {
  NOT_A_MEMBER: 'ההרשמה בדף זה מיועדת לחברי הארגון בלבד. ניתן לפנות למשרד להצטרפות.',
  ALREADY_REGISTERED: 'את/ה כבר רשום/ה לפעילות זו, ואין צורך להירשם שוב.',
  NOT_ELIGIBLE: 'לצערנו הפעילות אינה מתאימה לך לפי הקריטריונים שהוגדרו. לשאלות ניתן לפנות למשרד.',
  REMOVED: 'מצטערים, אתה לא יכול להירשם. אנא פנה לצוות החצר.',
  RESTRICTED: 'קיימת הגבלת רישום על חשבונך, ולכן לא ניתן להירשם דרך האתר. אנא פנו למשרד הארגון.',
  NO_SHOW_BLOCK: 'לא ניתן להירשם כעת עקב אי-הגעה ללא ביטול מראש למספר פעילויות בחצי השנה האחרונה. אנא פנו למשרד הארגון.',
  AMBIGUOUS: 'לא ניתן להשלים את ההרשמה באמצעות דף זה. אנא פנו למשרד הארגון.',
  CLOSED: 'ההרשמה סגורה.',
  PENDING_APPROVAL: 'ההרשמה התקבלה. אחרי ההרשמה צריך אישור שלנו, ונעדכן אותך.',
};

export async function getPublicWorkshop(id: number) {
  const w = await prisma.workshop.findUnique({
    where: { id },
    include: {
      sessions: { orderBy: { date: 'asc' } },
      questions: { orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } },
    },
  });
  if (!w || w.isInternal || w.hiddenAt) throw notFound('הסדנה');
  const open = w.registrationOpen && (w.status === 'PUBLISHED' || w.status === 'ONGOING');
  let closedReason: string | null = null;
  const settings = await workshopSettings();
  if (!open) {
    closedReason =
      w.status === 'CANCELLED' ? 'הפעילות בוטלה'
      : w.status === 'FINISHED' ? 'הפעילות הסתיימה'
      : w.status === 'DRAFT' ? 'הפעילות טרם פורסמה'
      : w.closedMessage ?? settings.closedMessage;
  }
  return {
    id: w.id,
    kind: w.kind,
    name: w.name,
    subtitle: w.subtitle,
    description: w.description,
    startDate: toDateOnly(w.sessions[0]?.date),
    endDate: toDateOnly(w.sessions[w.sessions.length - 1]?.date),
    startTime: w.startTime,
    endTime: w.endTime,
    sessionCount: w.sessions.length,
    // להוספה ליומן אחרי ההרשמה
    sessions: w.sessions.map((s) => ({ date: toDateOnly(s.date)!, startTime: s.startTime ?? w.startTime, endTime: s.endTime ?? w.endTime })),
    isPaid: w.isPaid,
    price: w.price,
    priceType: w.priceType,
    registrationRequired: w.registrationMode === 'REQUIRED',
    registrationMode: w.registrationMode,
    familyChoices: w.familyType === 'PARENTS_EVENING' ? FAMILY_CHOICES : null,
    registrationOpen: open,
    waitlistAvailable: waitlistOpen(w),
    closedReason,
    questions: w.questions.map((q) => ({
      id: q.id,
      text: q.text,
      type: q.type,
      required: q.required,
      options: q.options.map((o) => ({ id: o.id, label: o.label })),
    })),
  };
}

export async function findMemberByPhone(phone: string) {
  const normalized = normalizePhone(phone);
  if (normalized.length < 9) throw new AppError(400, 'VALIDATION', 'מספר טלפון לא תקין');
  const members = await prisma.member.findMany({ where: { phoneNormalized: normalized }, select: { id: true } });
  if (members.length === 0) throw new AppError(404, 'NOT_A_MEMBER', DEFAULT_MESSAGES.NOT_A_MEMBER);
  if (members.length > 1) throw new AppError(409, 'BLOCKED', DEFAULT_MESSAGES.AMBIGUOUS);
  return members[0].id;
}

/** ממפה כל סיבת דחייה להודעה ייעודית, בלי לחשוף פרטים אישיים */
const sanitize = async (e: unknown): Promise<never> => {
  const fallbackReject = (await workshopSettings()).rejectMessage;
  if (!(e instanceof AppError)) throw e;
  switch (e.code) {
    case 'ANSWERS_INVALID':
    case 'FAMILY_CHOICE_REQUIRED':
    case 'WORKSHOP_NOT_FOUND':
      throw e;
    case 'REGISTRATION_CLOSED': {
      const custom = (e.details as { customMessage?: string | null } | undefined)?.customMessage;
      throw new AppError(e.status, e.code, custom ?? e.message);
    }
    case 'ALREADY_REGISTERED':
      throw new AppError(409, 'ALREADY_REGISTERED', DEFAULT_MESSAGES.ALREADY_REGISTERED);
    case 'NOT_ELIGIBLE': {
      const custom = (e.details as { customMessage?: string | null } | undefined)?.customMessage;
      throw new AppError(422, 'NOT_ELIGIBLE', custom ?? fallbackReject);
    }
    case 'RESTRICTED':
      throw new AppError(403, 'RESTRICTED', DEFAULT_MESSAGES.RESTRICTED);
    case 'NO_SHOW_BLOCK':
      throw new AppError(403, 'NO_SHOW_BLOCK', DEFAULT_MESSAGES.NO_SHOW_BLOCK);
    // מורחק או בתקופת ניסיון: הנוסח מהאפיון, בלי לפרט את הסיבה
    case 'MEMBER_REMOVED':
    case 'PROBATION':
      throw new AppError(409, 'BLOCKED', DEFAULT_MESSAGES.REMOVED);
    // לא פעיל וחבר מרחוק: לפי האפיון האתר מציג להם את הסיבה ואיך לחזור
    case 'BLOCKED':
      throw new AppError(409, 'BLOCKED', (e as AppError).message);
    default:
      throw new AppError(409, 'BLOCKED', DEFAULT_MESSAGES.AMBIGUOUS);
  }
};

export async function publicCheck(workshopId: number, phone: string) {
  const memberId = await findMemberByPhone(phone);
  try {
    await prisma.$transaction((tx) => assertCanRegister(tx, memberId, workshopId, null, { source: 'PUBLIC' }));
  } catch (e) {
    await sanitize(e);
  }
  return { ok: true };
}

/** payment מגיע רק מהממשק של אתר העמותה, אף פעם לא מהדפים הציבוריים של ה-CRM */
export async function publicRegister(workshopId: number, phone: string, answers: AnswerInput[], familyChoice?: FamilyChoice | null, payment?: { reference: string; amount: number }) {
  const memberId = await findMemberByPhone(phone);
  try {
    await registerMember(memberId, workshopId, answers, { source: 'PUBLIC', familyChoice, payment });
  } catch (e) {
    await sanitize(e);
  }
  const w = await prisma.workshop.findUnique({ where: { id: workshopId }, select: { completionMessage: true, familyType: true, hasAcceptance: true, acceptanceMessage: true } });
  if (w?.familyType === 'PARENTS_EVENING') return { ok: true, message: DEFAULT_MESSAGES.PENDING_APPROVAL };
  const settings = await workshopSettings();
  if (w?.hasAcceptance) return { ok: true, message: w.acceptanceMessage ?? settings.acceptanceMessage };
  return { ok: true, message: w?.completionMessage ?? settings.completionMessage };
}

/** העלאת קובץ בטופס הציבורי: רק למי שבאמת יכול להירשם (או להצטרף להמתנה) */
export async function publicUploadAnswer(workshopId: number, phone: string, data: unknown, name: string) {
  const memberId = await findMemberByPhone(phone);
  try {
    const w = await prisma.workshop.findUnique({ where: { id: workshopId } });
    if (w && waitlistOpen(w)) await assertNotRestricted(prisma, memberId, w);
    else await prisma.$transaction((tx) => assertCanRegister(tx, memberId, workshopId, null, { source: 'PUBLIC' }));
  } catch (e) {
    await sanitize(e);
  }
  return uploadAnswerFile(workshopId, memberId, data, name, null);
}

export async function publicJoinWaitlist(workshopId: number, phone: string, answers: AnswerInput[]) {
  const memberId = await findMemberByPhone(phone);
  try {
    await joinWaitlist(workshopId, memberId, answers);
  } catch (e) {
    if (e instanceof AppError && ['WAITLIST_CLOSED', 'ALREADY_WAITING'].includes(e.code)) throw e;
    await sanitize(e);
  }
  return { ok: true, message: 'הוספנו אותך לרשימת ההמתנה, נעדכן אותך אם יתפנה מקום.' };
}
