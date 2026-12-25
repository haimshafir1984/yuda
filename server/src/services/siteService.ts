/** הנתונים והפעולות שאתר העמותה משתמש בהם. מוחזרים רק שדות שמותר להציג לציבור */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';
import { imageKind, readImage, siteImagePath } from './activityImages';
import * as pub from './publicService';
import * as scholarships from './scholarshipService';
import * as mutual from './mutualService';
import * as mutualQuestions from './mutualQuestions';
import * as study from './studyService';
import { createRequest } from './serviceRequestService';
import { answerLines, listRequestQuestions } from './requestQuestionService';
import { addIdea } from './voteService';
import { crmUrl } from '../lib/crmLinks';
import { waitlistOpen } from './waitlistService';
import * as seriesQuestions from './studySeriesQuestions';
import { parseYoutube, youtubeEmbedUrl, youtubeWatchUrl } from '../lib/youtube';

/** בפעילויות האלה ההשתתפות נקבעת על ידי הצוות */
const STAFF_ONLY_FAMILY = ['PARENTS_ACTIVITY', 'SUMMARY'];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך בצורה YYYY-MM-DD').refine((v) => !Number.isNaN(Date.parse(v)), 'תאריך לא תקין');
const flag = z.enum(['1', 'true']).optional().transform((v) => !!v);

export const activityQuerySchema = z.object({
  kind: z.enum(['WORKSHOP', 'EVENT']).optional(),
  holiday: flag,
  birthday: flag,
  fixed: z.string().trim().max(100).optional(),
  from: day.optional(),
  to: day.optional(),
});

type Row = Awaited<ReturnType<typeof loadRows>>[number];
const loadRows = (where: object) => prisma.workshop.findMany({ where, include: { sessions: { orderBy: { date: 'asc' } } } });

/** מצב אחד לכפתור ההרשמה באתר. "בקרוב" הוא רשימה נפרדת (/soon) */
function registrationState(w: Row, open: boolean) {
  if (w.status === 'FINISHED' || w.status === 'CANCELLED') return w.status;
  if (w.registrationMode === 'NOT_NEEDED') return 'NOT_REQUIRED';
  if (open) return 'OPEN';
  return waitlistOpen(w) ? 'CLOSED_WAITLIST' : 'CLOSED';
}

function siteActivity(w: Row) {
  const sessions = w.sessions.map((s) => ({ date: toDateOnly(s.date)!, startTime: s.startTime ?? w.startTime, endTime: s.endTime ?? w.endTime, title: s.title, summary: s.summary }));
  const live = w.status === 'PUBLISHED' || w.status === 'ONGOING';
  return {
    id: w.id,
    /** קישור ישיר למסך העריכה ב-CRM (נפתח רק לצוות מחובר) */
    editUrl: crmUrl(`/workshops/${w.id}`),
    kind: w.kind,
    name: w.name,
    subtitle: w.subtitle,
    description: w.description,
    facilitator: w.facilitator,
    facilitatorBio: w.facilitatorBio,
    facilitatorLink: w.facilitatorLink,
    facilitatorIsMember: w.facilitatorIsMember,
    location: w.location,
    audienceNote: w.audienceNote,
    uniqueTrait1: w.uniqueTrait1,
    uniqueTrait2: w.uniqueTrait2,
    ...siteVideo(w.videoUrl),
    image: siteImagePath(w.id, 'main', w.imageFileId),
    facilitatorImage: siteImagePath(w.id, 'facilitator', w.facilitatorImageFileId),
    cardImage: siteImagePath(w.id, 'card', w.cardImageFileId),
    shortDescription: w.shortDescription,
    richDescription: w.richDescription,
    priceNote: w.priceNote,
    bringNote: w.bringNote,
    facilitatorRole: w.facilitatorRole,
    status: w.status === 'PUBLISHED' ? 'UPCOMING' : w.status,
    activityType: w.activityType,
    fixedType: w.fixedType,
    seriesName: w.seriesName,
    socialType: w.socialType,
    isSocial: w.isSocial,
    isHoliday: w.isHoliday,
    isBirthday: w.isAnniversary,
    isParentsEvening: w.familyType === 'PARENTS_EVENING',
    isPaid: w.isPaid,
    price: w.isPaid ? w.price : null,
    priceType: w.isPaid ? w.priceType : null,
    registrationMode: w.registrationMode,
    registrationOpen: live && w.registrationOpen && !STAFF_ONLY_FAMILY.includes(w.familyType ?? ''),
    registrationState: registrationState(w, live && w.registrationOpen && !STAFF_ONLY_FAMILY.includes(w.familyType ?? '')),
    startDate: sessions[0]?.date ?? null,
    endDate: sessions[sessions.length - 1]?.date ?? null,
    nextSession: sessions.find((s) => s.date >= todayDateOnly()) ?? null,
    sessionCount: sessions.length,
    sessions,
  };
}

/**
 * בלי טווח תאריכים: מה שמוצג כרגע באתר (מפורסם, או סדנה שהתחילה וההרשמה אליה עדיין פתוחה).
 * עם טווח (ללוח חודשי): כל פעילות עם מפגש בטווח שפורסמה, מתקיימת או הסתיימה. פעילות שבוטלה לא נכללת.
 */
export async function listActivities(q: z.infer<typeof activityQuerySchema>) {
  const calendar = !!(q.from || q.to);
  const rows = await loadRows({
    isInternal: false,
    status: { in: calendar ? ['PUBLISHED', 'ONGOING', 'FINISHED'] : ['PUBLISHED', 'ONGOING'] },
    ...(q.kind ? { kind: q.kind } : {}),
    ...(q.holiday ? { isHoliday: true } : {}),
    ...(q.birthday ? { isAnniversary: true } : {}),
    ...(q.fixed ? { fixedType: q.fixed } : {}),
    ...(calendar ? { sessions: { some: { date: { ...(q.from ? { gte: parseDateOnly(q.from) } : {}), ...(q.to ? { lte: parseDateOnly(q.to) } : {}) } } } } : {}),
  });
  const key = (a: ReturnType<typeof siteActivity>) => (calendar ? a.startDate : a.nextSession?.date ?? a.startDate) ?? '9999-99-99';
  return {
    items: rows
      .filter((w) => calendar || w.status === 'PUBLISHED' || w.registrationOpen)
      .map(siteActivity)
      .sort((a, b) => key(a).localeCompare(key(b)) || a.id - b.id),
  };
}

/** טיוטה ואירוע פנימי לא קיימים מבחינת האתר */
async function visible(id: number) {
  const [w] = await loadRows({ id, isInternal: false, status: { not: 'DRAFT' } });
  if (!w) throw notFound('הפעילות');
  return w;
}

/** תמונה נחשפת רק כשהפעילות עצמה גלויה לאתר */
export async function getActivityImage(id: number, kind: string) {
  await visible(id);
  return readImage(id, imageKind(kind));
}

export async function getActivity(id: number) {
  const w = await visible(id);
  const details = await pub.getPublicWorkshop(id);
  const activity = siteActivity(w);
  return {
    ...activity,
    registrationOpen: activity.registrationOpen && details.registrationOpen,
    // ההרשמה נסגרה בפועל (למשל המועד עבר) גם אם הדגל עדיין פתוח
    registrationState: activity.registrationState === 'OPEN' && !details.registrationOpen ? (details.waitlistAvailable ? 'CLOSED_WAITLIST' : 'CLOSED') : activity.registrationState,
    waitlistAvailable: details.waitlistAvailable,
    closedReason: details.closedReason,
    familyChoices: details.familyChoices,
    questions: details.questions,
  };
}

export const paymentSchema = z.object({
  reference: z.string({ required_error: 'חסר מספר אסמכתה' }).trim().min(1, 'חסר מספר אסמכתה').max(200),
  amount: z.number().positive('סכום לא תקין').max(1_000_000),
});
export type SitePayment = z.infer<typeof paymentSchema>;

/** האתר סולק, ואנחנו שומרים את האסמכתה. נבדק לפני ההרשמה כדי לא ליצור הרשמה עם תשלום שגוי */
export async function assertPaymentFits(workshopId: number, payment: SitePayment | undefined) {
  if (!payment) return;
  const w = await visible(workshopId);
  if (!w.isPaid) throw new AppError(400, 'VALIDATION', 'הפעילות בחינם, ולכן אין לדווח עליה תשלום', { fields: { payment: 'הפעילות בחינם' } });
}

// ---------- בקשת הצטרפות ----------

/** אותן אפשרויות שבטופס ההצטרפות של ה-CRM (client/src/lib/intake.ts). הרשימות נקבעו לפי טופס האתר (17.12) */
const choices = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
export const JOIN_OPTIONS = {
  required: ['firstName', 'lastName', 'birthDate', 'phone'],
  gender: choices([['FEMALE', 'אישה'], ['MALE', 'גבר']]),
  maritalStatus: choices([['SINGLE', 'רווק/ה'], ['MARRIED', 'נשוי/נשואה'], ['DIVORCED_NO_CHILDREN', 'גרוש/ה ללא ילדים'], ['DIVORCED_WITH_CHILDREN', 'גרוש/ה + ילדים'], ['OTHER', 'אחר']]),
  preferredChannel: choices([['SMS', 'הודעת SMS'], ['EMAIL', 'מייל']]),
  howHeard: choices([['FRIEND', 'חברים'], ['SOCIAL', 'רשתות חברתיות'], ['ORGANIZATION', 'המלצת איש מקצוע / ארגון אחר'], ['OTHER', 'אחר']]),
  /** השדה community מקבל את הטקסט עצמו */
  communities: ['ליטאית', 'חסידית', 'ספרדית', 'חב"ד', 'חוזרים בתשובה', 'אחר'],
};
export const JOIN_MESSAGE = 'תודה! נבדוק את הפרטים ונחזור אליך בהודעה.';

// ---------- בקשות סיוע ----------

export const AID_CATEGORIES = {
  SUPPORT: 'תמיכה וליווי',
  RIGHTS: 'סיוע במיצוי זכויות',
  PSYCH_EXTERNAL: 'טיפולים פסיכולוגיים',
  HEALTH: 'ייעוץ בנושאי בריאות',
  FAMILY_MEDIATION: 'גישור מול בני משפחה',
  BUREAUCRATIC: 'הפנינג בירוקרטיה',
} as const;
type AidCategory = keyof typeof AID_CATEGORIES;

export const aidSchema = z.object({
  phone: z.string().trim().min(1, 'יש להזין מספר טלפון'),
  category: z.enum(Object.keys(AID_CATEGORIES) as [AidCategory, ...AidCategory[]], { errorMap: () => ({ message: 'קטגוריה לא מוכרת' }) }),
  description: z.string({ required_error: 'יש לתאר את הצורך' }).trim().min(1, 'יש לתאר את הצורך').max(3000),
  // תוספת: תשובות לשאלות של הסוג. כששולחים את השדה, גם שאלות החובה נבדקות
  answers: z.array(z.object({ questionId: z.number().int(), value: z.union([z.string().max(1000), z.array(z.string().max(120)).max(30)]) })).max(40).optional(),
});

/** קטגוריות הבקשה, ולכל אחת השאלות שהוגדרו ב-CRM */
export async function aidCategories() {
  const questions = await listRequestQuestions();
  return Object.entries(AID_CATEGORIES).map(([value, label]) => ({
    value,
    label,
    questions: questions.filter((q) => q.requestType === value).map(({ requestType: _, ...q }) => q),
  }));
}

const AID_MESSAGE = 'הבקשה נקלטה, ניצור איתך קשר תוך עד שבוע';
const BUREAUCRACY_MESSAGE = 'יופי, אנחנו שומרים את הפניה ונעדכן אותך כשיהיה מועד להפנינג.';

export async function submitAidRequest(input: z.infer<typeof aidSchema>) {
  const memberId = await pub.findMemberByPhone(input.phone);
  const lines = input.answers ? await answerLines(input.category, input.answers) : [];
  const description = [input.description, lines.join('\n')].filter(Boolean).join('\n\n');
  if (description.length > 5000) throw new AppError(400, 'VALIDATION', 'התשובות ארוכות מדי', { fields: { answers: 'התשובות ארוכות מדי' } });
  await createRequest({
    memberId,
    type: input.category,
    subject: `פנייה מהאתר: ${AID_CATEGORIES[input.category]}`,
    description,
    source: 'WEBSITE',
    priority: 'NORMAL',
  } as Parameters<typeof createRequest>[0]);
  // לא מחזירים מזהה או פרט כלשהו על הפנייה
  return { ok: true, message: input.category === 'BUREAUCRATIC' ? BUREAUCRACY_MESSAGE : AID_MESSAGE };
}

// ---------- תכנית מלגות לסטודנטים ----------

const CANDIDACY_MESSAGE = 'המועמדות שלך התקבלה, נבדוק אותה ידנית, ונודיע לך אם התקבלת.';
const REMINDER_MESSAGE = 'רשמנו. נשלח לך הודעה כשתיפתח ההרשמה למחזור הבא.';
const BLOCKED_MESSAGE = 'לא ניתן להשלים את הבקשה דרך האתר. אנא פנו למשרד הארגון.';

const phoneField = z.string({ required_error: 'יש להזין מספר טלפון' }).trim().min(1, 'יש להזין מספר טלפון');
export const scholarshipApplySchema = z.object({ phone: phoneField, answers: z.string().trim().max(4000).optional(), responses: scholarships.applyAnswersSchema });
export const reminderSchema = z.object({ phone: phoneField });
export const mutualApplySchema = z.object({ phone: phoneField, answers: z.string().trim().max(3000).optional(), responses: mutualQuestions.answersSchema });

/** חבר לפי טלפון. מורחק נדחה בהודעה כללית, בלי לגלות את הסיבה */
async function allowedMember(phone: string) {
  const memberId = await pub.findMemberByPhone(phone);
  const m = await prisma.member.findUniqueOrThrow({ where: { id: memberId }, select: { status: true } });
  if (m.status !== 'ACTIVE') throw new AppError(409, 'BLOCKED', BLOCKED_MESSAGE);
  return memberId;
}

export async function applyForMutual(cycleId: number, input: z.infer<typeof mutualApplySchema>) {
  await mutual.assertTakesApplications(cycleId);
  const memberId = await allowedMember(input.phone);
  const structured = await mutualQuestions.formatAnswers(cycleId, input.responses);
  const extra = input.answers?.trim();
  const answers = [structured, extra ? (structured ? `הערות נוספות\n${extra}` : extra) : null].filter(Boolean).join('\n\n') || null;
  try {
    await mutual.addCandidate(cycleId, { memberId, answers });
  } catch (e) {
    if (e instanceof AppError && (e.code === 'ALREADY_CANDIDATE' || e.code === 'ALREADY_PARTICIPANT')) throw new AppError(409, 'ALREADY_APPLIED', 'כבר הגשת מועמדות למחזור זה, ואין צורך להגיש שוב.');
    throw e;
  }
  return { ok: true, message: CANDIDACY_MESSAGE };
}

export async function applyForScholarship(cycleId: number, input: z.infer<typeof scholarshipApplySchema>) {
  await scholarships.assertTakesApplications(cycleId);
  const memberId = await allowedMember(input.phone);
  try {
    const answers = await scholarships.formatApplicationAnswers(cycleId, input.responses, input.answers || null);
    await scholarships.addCandidate(cycleId, { memberId, answers });
  } catch (e) {
    if (e instanceof AppError && e.code === 'DUPLICATE') throw new AppError(409, 'ALREADY_APPLIED', 'כבר הגשת מועמדות למחזור זה, ואין צורך להגיש שוב.');
    throw e;
  }
  return { ok: true, message: CANDIDACY_MESSAGE };
}

// ---------- צא ולמד ----------

export const studyApplySchema = z.object({ phone: phoneField, answers: z.string().trim().max(4000).optional() });
export const studyRegisterSchema = z.object({ phone: phoneField, responses: seriesQuestions.answersSchema });
export const studyVoteSchema = z.object({
  phone: phoneField,
  itemIds: z.array(z.number().int().positive()).max(50).default([]),
  freeTitle: z.string().trim().max(150).optional(),
  freeText: z.string().trim().max(2000).optional(),
});

export async function applyToStudyClub(input: z.infer<typeof studyApplySchema>) {
  const memberId = await allowedMember(input.phone);
  await study.applyToClub({ memberId, answers: input.answers || null });
  return { ok: true, message: 'המועמדות שלך התקבלה, נבדוק אותה ידנית, ונודיע לך אם התקבלת.' };
}

export async function registerToStudySeries(seriesId: number, input: z.infer<typeof studyRegisterSchema>) {
  const memberId = await allowedMember(input.phone);
  const answers = await seriesQuestions.formatAnswers(seriesId, input.responses);
  await study.register(seriesId, memberId, { answers });
  return { ok: true, message: 'ההרשמה התקבלה וממתינה לאישור ידני של המנהל. נעדכן אותך בהודעה.' };
}

export async function castStudyVote(input: z.infer<typeof studyVoteSchema>) {
  const memberId = await allowedMember(input.phone);
  await study.castVote({ memberId, itemIds: input.itemIds, freeTitle: input.freeTitle || null, freeText: input.freeText || null });
  return { ok: true, message: 'תודה, ההצבעה נשמרה.' };
}

export async function requestScholarshipReminder(input: z.infer<typeof reminderSchema>) {
  await scholarships.requestReminder(await allowedMember(input.phone));
  return { ok: true, message: REMINDER_MESSAGE };
}

// ---------- רעיונות של חברים ----------

const IDEA_TYPES = { WORKSHOP: 'סדנה', EVENT: 'אירוע', PROJECT: 'פרויקט מתמשך', OTHER: 'אחר' } as const;

export const ideaSchema = z.object({
  phone: z.string().trim().min(1, 'יש להזין מספר טלפון'),
  text: z.string().trim().min(1, 'יש לכתוב את הרעיון').max(2000),
  type: z.enum(['WORKSHOP', 'EVENT', 'PROJECT', 'OTHER']).optional(),
  wantsToLead: z.boolean().optional(),
});

/** סוג הרעיון והרצון להוביל נשמרים בראש הטקסט, כדי שיוצגו לצוות במסך הקיים */
export async function submitIdea(input: z.infer<typeof ideaSchema>) {
  const head = [
    input.type ? `סוג: ${IDEA_TYPES[input.type]}` : null,
    input.wantsToLead === undefined ? null : `רוצה להוביל: ${input.wantsToLead ? 'כן' : 'לא'}`,
  ].filter(Boolean).join(' · ');
  return addIdea(await pub.findMemberByPhone(input.phone), head ? `${head}\n${input.text}` : input.text);
}

/** סרטון יוטיוב לדף הפעילות: קישור לצפייה, כתובת הטמעה, ואם זה סרטון אורך (shorts). תוספת בלבד */
function siteVideo(url: string | null) {
  const y = url ? parseYoutube(url) : null;
  return { videoUrl: y ? youtubeWatchUrl(y.id) : null, videoEmbedUrl: y ? youtubeEmbedUrl(y.id) : null, videoVertical: y ? (url as string).includes('#shorts') : false };
}
