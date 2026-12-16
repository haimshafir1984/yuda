import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { REQUEST_TYPES } from '../socialValidation';

/** "הגדרת שאלות" לכל סוג פנייה: השאלות שיופיעו בטופס הבקשה באתר */
export const requestQuestionSchema = z
  .object({
    requestType: z.enum(REQUEST_TYPES),
    text: z.string().trim().min(1, 'נוסח השאלה הוא שדה חובה').max(300),
    type: z.enum(['TEXT', 'SINGLE_CHOICE', 'MULTI_CHOICE']),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1, 'אפשרות לא יכולה להיות ריקה').max(120)).max(30).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.type !== 'TEXT' && new Set(v.options).size < 2) ctx.addIssue({ code: 'custom', path: ['options'], message: 'שאלת בחירה דורשת לפחות שתי אפשרויות שונות' });
  });
type Input = z.infer<typeof requestQuestionSchema>;

const dto = (q: { id: number; requestType: string; text: string; type: string; required: boolean; options: string | null }) => ({
  id: q.id,
  requestType: q.requestType,
  text: q.text,
  type: q.type,
  required: q.required,
  options: q.options ? (JSON.parse(q.options) as string[]) : [],
});

const data = (input: Input) => ({
  requestType: input.requestType,
  text: input.text,
  type: input.type,
  required: input.required,
  options: input.type === 'TEXT' ? null : JSON.stringify([...new Set(input.options)]),
});

export const listRequestQuestions = async (requestType?: string) =>
  (await prisma.requestQuestion.findMany({ where: { removedAt: null, ...(requestType ? { requestType } : {}) }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })).map(dto);

export async function addRequestQuestion(input: Input) {
  const last = await prisma.requestQuestion.aggregate({ where: { requestType: input.requestType }, _max: { sortOrder: true } });
  return dto(await prisma.requestQuestion.create({ data: { ...data(input), sortOrder: (last._max.sortOrder ?? 0) + 1 } }));
}

const existing = async (id: number) => {
  const q = await prisma.requestQuestion.findUnique({ where: { id } });
  if (!q || q.removedAt) throw notFound('השאלה');
};

export async function updateRequestQuestion(id: number, input: Input) {
  await existing(id);
  return dto(await prisma.requestQuestion.update({ where: { id }, data: data(input) }));
}

export async function removeRequestQuestion(id: number) {
  await existing(id);
  await prisma.requestQuestion.update({ where: { id }, data: { removedAt: new Date() } });
}

/** בודק את התשובות מהאתר מול השאלות של הסוג, ומחזיר אותן כשורות "שאלה: תשובה" */
export async function answerLines(requestType: string, answers: { questionId: number; value: string | string[] }[]) {
  const questions = await listRequestQuestions(requestType);
  const bad = (message: string) => new AppError(400, 'VALIDATION', message, { fields: { answers: message } });
  if (answers.some((a) => !questions.some((q) => q.id === a.questionId))) throw bad('אחת השאלות אינה קיימת בטופס');
  return questions.flatMap((q) => {
    const values = [answers.find((a) => a.questionId === q.id)?.value ?? []].flat().map((v) => v.trim()).filter(Boolean);
    if (!values.length) {
      if (q.required) throw bad(`יש לענות על השאלה: ${q.text}`);
      return [];
    }
    if (q.type !== 'TEXT' && values.some((v) => !q.options.includes(v))) throw bad(`תשובה שאינה מהרשימה: ${q.text}`);
    if (q.type !== 'MULTI_CHOICE' && values.length > 1) throw bad(`אפשר לענות תשובה אחת בלבד: ${q.text}`);
    return [`${q.text}: ${values.join(', ')}`];
  });
}
