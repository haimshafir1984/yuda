/** שאלות מועמדות למחזור אלו לאלו: כמו שאלות המועמדות בתכנית מלגות. התשובות נשמרות כטקסט קריא */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';

const id = z.number().int().positive();

export const questionSchema = z.object({
  text: z.string().trim().min(1, 'נוסח השאלה הוא שדה חובה').max(300),
  type: z.enum(['TEXT', 'SINGLE_CHOICE', 'MULTI_CHOICE']),
  required: z.boolean().default(false),
  options: z.array(z.object({ label: z.string().trim().min(1, 'אפשרות לא יכולה להיות ריקה').max(120) })).default([]),
}).superRefine((v, ctx) => {
  if (v.type !== 'TEXT' && v.options.length < 2) ctx.addIssue({ code: 'custom', path: ['options'], message: 'שאלת בחירה דורשת לפחות שתי אפשרויות' });
});
export const reorderSchema = z.object({ ids: z.array(id).max(100) });
export const answersSchema = z.array(z.object({ questionId: id, textValue: z.string().max(2000).nullish(), optionId: id.nullish(), optionIds: z.array(id).nullish() })).default([]);

export const questionDto = (q: { id: number; text: string; type: string; required: boolean; options: { id: number; label: string }[] }) =>
  ({ id: q.id, text: q.text, type: q.type, required: q.required, options: q.options.map((o) => ({ id: o.id, label: o.label })) });
export const questionInclude = { options: { orderBy: { sortOrder: 'asc' as const } } };

async function needCycle(cycleId: number) {
  if (!(await prisma.mutualCycle.findUnique({ where: { id: cycleId }, select: { id: true } }))) throw notFound('המחזור');
}

export async function listQuestions(cycleId: number) {
  await needCycle(cycleId);
  const qs = await prisma.mutualQuestion.findMany({ where: { cycleId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude });
  return qs.map(questionDto);
}

export async function addQuestion(cycleId: number, input: z.infer<typeof questionSchema>) {
  await needCycle(cycleId);
  const max = await prisma.mutualQuestion.aggregate({ where: { cycleId }, _max: { sortOrder: true } });
  await prisma.mutualQuestion.create({
    data: {
      cycleId, text: input.text, type: input.type, required: input.required, sortOrder: (max._max.sortOrder ?? 0) + 1,
      options: input.type !== 'TEXT' ? { create: input.options.map((o, i) => ({ label: o.label, sortOrder: i })) } : undefined,
    },
  });
  return listQuestions(cycleId);
}

export async function updateQuestion(questionId: number, input: z.infer<typeof questionSchema>) {
  const q = await prisma.mutualQuestion.findUnique({ where: { id: questionId } });
  if (!q) throw notFound('השאלה');
  await prisma.$transaction(async (tx) => {
    await tx.mutualQuestion.update({ where: { id: questionId }, data: { text: input.text, type: input.type, required: input.required } });
    await tx.mutualQuestionOption.deleteMany({ where: { questionId } });
    if (input.type !== 'TEXT') await tx.mutualQuestionOption.createMany({ data: input.options.map((o, i) => ({ questionId, label: o.label, sortOrder: i })) });
  });
  return listQuestions(q.cycleId);
}

export async function deleteQuestion(questionId: number) {
  const q = await prisma.mutualQuestion.findUnique({ where: { id: questionId } });
  if (!q) throw notFound('השאלה');
  await prisma.mutualQuestion.delete({ where: { id: questionId } });
  return listQuestions(q.cycleId);
}

export async function reorderQuestions(cycleId: number, ids: number[]) {
  const existing = await prisma.mutualQuestion.findMany({ where: { cycleId }, select: { id: true } });
  if (ids.length !== existing.length || !existing.every((e) => ids.includes(e.id))) throw new AppError(422, 'BAD_ORDER', 'רשימת השאלות לא תואמת');
  await prisma.$transaction(ids.map((qid, i) => prisma.mutualQuestion.update({ where: { id: qid }, data: { sortOrder: i + 1 } })));
  return listQuestions(cycleId);
}

/** בודק תשובות מהאתר מול שאלות המחזור ומחזיר טקסט קריא. מחזור בלי שאלות: null */
export async function formatAnswers(cycleId: number, answers: z.infer<typeof answersSchema>) {
  const qs = await prisma.mutualQuestion.findMany({ where: { cycleId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: questionInclude });
  if (!qs.length) return null;
  const errors: Record<number, string> = {};
  const lines: string[] = [];
  for (const q of qs) {
    const a = answers.find((x) => x.questionId === q.id);
    let shown = '';
    if (q.type === 'TEXT') shown = a?.textValue?.trim() ?? '';
    else if (q.type === 'SINGLE_CHOICE') {
      const opt = a?.optionId ? q.options.find((o) => o.id === a.optionId) : undefined;
      if (a?.optionId && !opt) errors[q.id] = 'האפשרות שנבחרה אינה תקפה';
      shown = opt?.label ?? '';
    } else {
      const picked = (a?.optionIds ?? []).map((oid) => q.options.find((o) => o.id === oid));
      if (picked.some((o) => !o)) errors[q.id] = 'אחת האפשרויות שנבחרו אינה תקפה';
      shown = picked.filter(Boolean).map((o) => o!.label).join(', ');
    }
    if (!shown && q.required && !errors[q.id]) errors[q.id] = 'שאלת חובה';
    lines.push(`${q.text}\n${shown || '—'}`);
  }
  if (answers.some((a) => !qs.some((q) => q.id === a.questionId))) throw new AppError(422, 'ANSWERS_INVALID', 'התקבלו תשובות לשאלות שאינן שייכות למחזור');
  if (Object.keys(errors).length) throw new AppError(422, 'ANSWERS_INVALID', 'יש להשלים את שאלות הטופס', { errors });
  return lines.join('\n\n');
}
