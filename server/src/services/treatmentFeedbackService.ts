/** משובי מטופל בשפ"ח: שאלות שהעו"סית הראשית מגדירה, ומענה בקישור אישי */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { parseDateOnly, todayDateOnly } from '../lib/dates';

export const FEEDBACK_KINDS = { START: 'משוב התחלה', MID: 'משוב אמצע', END: 'משוב סיום' } as const;
export type FeedbackKind = keyof typeof FEEDBACK_KINDS;
export const FEEDBACK_TYPES = { SHORT: 'תשובה קצרה', LONG: 'תשובה ארוכה', RATING: 'דירוג 1 עד 5' } as const;

export interface Question { text: string; type: keyof typeof FEEDBACK_TYPES; required: boolean }

export const templateSchema = z.object({
  questions: z.array(z.object({ text: z.string().trim().min(1, 'יש להזין נוסח').max(500), type: z.enum(['SHORT', 'LONG', 'RATING']), required: z.boolean() })).max(40),
});
export const answerSchema = z.object({ answers: z.array(z.union([z.string().max(4000), z.number().int().min(1).max(5), z.null()])).max(40) });

export async function feedbackQuestions(kind: FeedbackKind): Promise<Question[]> {
  const row = await prisma.treatmentFeedbackTemplate.findUnique({ where: { kind } });
  return row ? (JSON.parse(row.questions) as Question[]) : [];
}

export async function listTemplates() {
  const kinds = Object.keys(FEEDBACK_KINDS) as FeedbackKind[];
  return { kinds: FEEDBACK_KINDS, types: FEEDBACK_TYPES, templates: Object.fromEntries(await Promise.all(kinds.map(async (k) => [k, await feedbackQuestions(k)]))) };
}

export async function saveTemplate(kind: string, questions: Question[]) {
  if (!(kind in FEEDBACK_KINDS)) throw notFound('סוג המשוב');
  const value = JSON.stringify(questions);
  await prisma.treatmentFeedbackTemplate.upsert({ where: { kind }, create: { kind, questions: value }, update: { questions: value } });
  return listTemplates();
}

export async function treatmentFeedbacks(treatmentId: number) {
  if (!(await prisma.psychologicalTreatment.findUnique({ where: { id: treatmentId } }))) throw notFound('תהליך השפ"ח');
  const rows = await prisma.treatmentFeedback.findMany({ where: { treatmentId }, orderBy: { id: 'asc' } });
  const kinds = Object.keys(FEEDBACK_KINDS) as FeedbackKind[];
  const missing = (await Promise.all(kinds.map(async (k) => ((await feedbackQuestions(k)).length ? null : FEEDBACK_KINDS[k])))).filter(Boolean) as string[];
  return {
    kinds: FEEDBACK_KINDS,
    withoutQuestions: missing,
    items: rows.map((f) => {
      const questions = JSON.parse(f.questions) as Question[];
      const answers = f.answers ? (JSON.parse(f.answers) as (string | number | null)[]) : null;
      return {
        id: f.id, kind: f.kind, sentAt: f.sentAt.toISOString(), submittedAt: f.submittedAt?.toISOString() ?? null, overdue: !!f.overdueAt && !f.submittedAt,
        answers: answers ? questions.map((q, i) => ({ question: q.text, answer: answers[i] ?? null })) : null,
      };
    }),
  };
}

// ---------- מענה ציבורי ----------

async function load(token: string) {
  const f = await prisma.treatmentFeedback.findUnique({ where: { token }, include: { treatment: { include: { member: true } } } });
  if (!f) throw notFound('המשוב');
  return f;
}

export async function publicFeedback(token: string) {
  const f = await load(token);
  return { title: FEEDBACK_KINDS[f.kind as FeedbackKind], firstName: f.treatment.member.firstName, submitted: !!f.submittedAt, questions: f.submittedAt ? [] : (JSON.parse(f.questions) as Question[]) };
}

export async function submitFeedback(token: string, answers: (string | number | null)[]) {
  const f = await load(token);
  const questions = JSON.parse(f.questions) as Question[];
  const fields: Record<string, string> = {};
  const clean = questions.map((q, i) => {
    const a = answers[i];
    const empty = a === undefined || a === null || (typeof a === 'string' && !a.trim());
    if (empty) {
      if (q.required) fields[`answers.${i}`] = 'שאלת חובה';
      return null;
    }
    if ((q.type === 'RATING') !== (typeof a === 'number')) fields[`answers.${i}`] = 'תשובה לא תקינה';
    return a;
  });
  if (Object.keys(fields).length) throw new AppError(400, 'VALIDATION', 'יש לענות על כל שאלות החובה', { fields });
  const { count } = await prisma.treatmentFeedback.updateMany({ where: { id: f.id, submittedAt: null }, data: { submittedAt: new Date(), answers: JSON.stringify(clean) } });
  if (!count) throw new AppError(409, 'ALREADY_SUBMITTED', 'המשוב כבר נשלח, תודה');
  await prisma.treatmentTask.create({ data: { treatmentId: f.treatmentId, title: `התקבל ${FEEDBACK_KINDS[f.kind as FeedbackKind]} מהמטופל: לקרוא בלשונית משובים`, dueDate: parseDateOnly(todayDateOnly()) } });
  await prisma.treatmentEvent.create({ data: { treatmentId: f.treatmentId, type: 'FEEDBACK', description: `התקבל ${FEEDBACK_KINDS[f.kind as FeedbackKind]}`, date: new Date(), performedBy: 'מטופל' } });
  return { ok: true };
}
