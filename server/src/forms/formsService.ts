/**
 * שאלונים ומשובים (טופס אחד, שני סוגים).
 * מה שהאפיון משאיר פתוח לא נבנה: מענה אנונימי, שליחה אוטומטית, QR,
 * ו"כל חברי החצר יכולים לענות". ראו docs/remaining-work.md.
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentUser } from '../auth/context';
import { LEVEL, MATRIX } from '../auth/permissions';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly, toDateOnly } from '../lib/dates';
import { normalizePhone } from '../lib/phone';
import { sendToMember } from '../messaging/messageService';
import { activeMembers, attendeesOf, enrolledIn, linkColumns, studyClubMembers, listPrograms, OTHER_PROGRAMS, programName, programOf, ProgramRef, ProgramType } from './formPrograms';

export const QUESTION_TYPES = ['SHORT', 'LONG', 'CHECKBOX', 'RADIO', 'NUMBER', 'STARS', 'VERBAL'] as const;
export const LAYOUT_TYPES = ['HEADING', 'PAGE_BREAK'] as const;
export const VERBAL_OPTIONS = ['מרוצה מאוד', 'מרוצה', 'מרוצה חלקית', 'לא מרוצה'];
export const EVENT_PLACEHOLDER = '{שם_האירוע}';

export const formsMeta = {
  kinds: { SURVEY: 'שאלון', FEEDBACK: 'משוב' },
  statuses: { DRAFT: 'עדיין לא הופץ', OPEN: 'בהפצה כעת', CLOSED: 'נסגר' },
  types: {
    SHORT: 'שאלה פתוחה: תשובה קצרה', LONG: 'שאלה פתוחה: תשובה ארוכה', CHECKBOX: "צ'קבוקסים", RADIO: 'כפתורי רדיו',
    NUMBER: 'דירוג במספרים', STARS: 'דירוג כוכבים', VERBAL: 'דירוג מילולי', HEADING: 'כותרת משנה', PAGE_BREAK: 'מעבר עמוד',
  },
  verbalOptions: VERBAL_OPTIONS,
  placeholder: EVENT_PLACEHOLDER,
};

const text = (max: number) => z.string().trim().max(max);
const optionList = z.array(text(200).min(1, 'אפשרות ריקה')).max(30).default([]);

const questionShape = {
  type: z.enum([...QUESTION_TYPES, ...LAYOUT_TYPES]),
  text: text(2000).default(''),
  description: text(4000).nullish(),
  required: z.boolean().default(false),
  options: optionList,
  maxRating: z.number().int().min(2).max(10).nullish(),
};

export const itemSchema = z.object({
  ...questionShape,
  /** שאלה מותנית: אינדקס של שאלה קודמת ברשימה, והתשובה שמציגה את השאלה */
  showIf: z.object({ index: z.number().int().min(0), value: text(200).min(1) }).nullish(),
  bankQuestionId: z.number().int().positive().nullish(),
});

export const formSchema = z.object({
  kind: z.enum(['SURVEY', 'FEEDBACK']),
  name: text(200).min(1, 'יש להזין שם'),
  intro: text(4000).nullish(),
  closeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').nullish(),
  workshopId: z.number().int().positive().nullish(),
  programType: z.enum(OTHER_PROGRAMS).nullish(),
  programId: z.number().int().positive().nullish(),
  items: z.array(itemSchema).max(150).default([]),
});

export const bankQuestionSchema = z.object({
  category: text(100).min(1, 'יש להזין קטגוריה'),
  text: text(2000).min(1, 'יש להזין נוסח'),
  type: z.enum(QUESTION_TYPES),
  options: optionList,
  maxRating: z.number().int().min(2).max(10).nullish(),
});

const linkFields = { workshopId: z.number().int().positive().nullish(), programType: z.enum(OTHER_PROGRAMS).nullish(), programId: z.number().int().positive().nullish() };
export const copySchema = z.object({ name: text(200).min(1, 'יש להזין שם'), ...linkFields });
export const linkSchema = z.object(linkFields);
export const identifySchema = z.object({ phone: z.string().trim().min(9, 'יש להזין מספר טלפון').max(20) });
export const submitSchema = identifySchema.extend({
  answers: z.array(z.object({ itemId: z.number().int().positive(), value: z.union([z.string().max(5000), z.number(), z.array(z.string().max(200)).max(30)]) })).max(200),
});

type ItemInput = z.infer<typeof itemSchema>;

const bad = (message: string, field = '_') => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });
const parseOptions = (s: string | null): string[] => (s ? (JSON.parse(s) as string[]) : []);
const isQuestion = (type: string) => (QUESTION_TYPES as readonly string[]).includes(type);
const CHOICE = ['RADIO', 'CHECKBOX'];

/** אפשרויות ומקסימום דירוג לפי סוג השאלה */
function shapeOf(type: string, options: string[], maxRating: number | null | undefined, field: string) {
  if (CHOICE.includes(type)) {
    const unique = [...new Set(options)];
    if (unique.length < 2) throw bad('בשאלת בחירה צריך לפחות שתי אפשרויות שונות', field);
    return { options: JSON.stringify(unique), maxRating: null };
  }
  if (type === 'VERBAL') {
    // יוצר הטופס מגדיר את אפשרויות הדירוג. בלי הגדרה, ברירת המחדל
    const unique = [...new Set(options.map((o) => o.trim()).filter(Boolean))];
    if (unique.length === 1) throw bad('בדירוג מילולי צריך לפחות שתי אפשרויות שונות', field);
    return { options: JSON.stringify(unique.length ? unique : VERBAL_OPTIONS), maxRating: null };
  }
  if (type === 'NUMBER') return { options: null, maxRating: maxRating ?? 5 };
  if (type === 'STARS') return { options: null, maxRating: 5 };
  return { options: null, maxRating: null };
}

/** בונה את שורות השאלות. שאלה מהמאגר נלקחת כפי שהיא: אי אפשר לשנות את הנוסח או את האפשרויות */
async function buildItems(kind: string, items: ItemInput[]) {
  const bankIds = items.flatMap((i) => (i.bankQuestionId ? [i.bankQuestionId] : []));
  if (bankIds.length && kind !== 'FEEDBACK') throw bad('מאגר השאלות מיועד למשובים בלבד', 'items');
  const bank = new Map((await prisma.bankQuestion.findMany({ where: { id: { in: bankIds } } })).map((q) => [q.id, q]));

  const rows = items.map((it, position) => {
    const field = `items.${position}`;
    let row: { type: string; text: string; options: string | null; maxRating: number | null; bankQuestionId: number | null };
    if (it.bankQuestionId) {
      const q = bank.get(it.bankQuestionId);
      if (!q) throw bad('שאלה מהמאגר לא נמצאה', field);
      row = { type: q.type, text: q.text, options: q.options, maxRating: q.maxRating, bankQuestionId: q.id };
    } else {
      if (it.type !== 'PAGE_BREAK' && !it.text) throw bad('יש להזין נוסח', field);
      row = { type: it.type, text: it.text, bankQuestionId: null, ...shapeOf(it.type, it.options, it.maxRating, field) };
    }
    return { ...row, position, description: it.description || null, required: isQuestion(row.type) && it.required, showIfPosition: it.showIf?.index ?? null, showIfValue: it.showIf?.value ?? null };
  });

  for (const r of rows) {
    if (r.showIfPosition === null) continue;
    const parent = rows[r.showIfPosition];
    const field = `items.${r.position}`;
    if (!parent || r.showIfPosition >= r.position || !['RADIO', 'CHECKBOX', 'VERBAL'].includes(parent.type))
      throw bad('שאלה מותנית חייבת להיות תלויה בשאלת בחירה שמופיעה לפניה', field);
    if (!parseOptions(parent.options).includes(r.showIfValue!)) throw bad('התשובה שמציגה את השאלה אינה אחת מהאפשרויות', field);
  }
  return rows;
}

/** הקישור שנבחר בבקשה: סדנה / אירוע, או תכנית אחרת */
type LinkInput = { workshopId?: number | null; programType?: string | null; programId?: number | null };
const linkOfInput = (i: LinkInput): ProgramRef | null =>
  i.workshopId ? { type: 'WORKSHOP', id: i.workshopId } : i.programType && i.programId ? { type: i.programType as ProgramType, id: i.programId } : null;

async function requireProgram(p: ProgramRef | null) {
  if (p && !(await programName(p))) throw bad('התכנית לא נמצאה', 'workshopId');
}

const include = {
  workshop: { select: { id: true, name: true } },
  items: { orderBy: { position: 'asc' } },
  _count: { select: { responses: true } },
} satisfies Prisma.FormInclude;
type FormRow = Prisma.FormGetPayload<{ include: typeof include }>;

/** שאלון נסגר מעצמו אחרי תאריך הסגירה (היום עצמו עדיין פתוח) */
const statusOf = (f: { status: string; closeDate: string | null }) => (f.status === 'OPEN' && f.closeDate && f.closeDate < todayDateOnly() ? 'CLOSED' : f.status);

const resolve = (t: string, workshopName?: string | null) => t.split(EVENT_PLACEHOLDER).join(workshopName ?? EVENT_PLACEHOLDER);

const itemDto = (i: FormRow['items'][number], workshopName?: string | null) => ({
  id: i.id,
  position: i.position,
  type: i.type,
  text: i.bankQuestionId ? resolve(i.text, workshopName) : i.text,
  template: i.text,
  description: i.description,
  required: i.required,
  options: parseOptions(i.options),
  maxRating: i.maxRating,
  showIf: i.showIfPosition === null ? null : { index: i.showIfPosition, value: i.showIfValue! },
  bankQuestionId: i.bankQuestionId,
});

async function dto(f: FormRow) {
  const program = programOf(f);
  const linkedName = await programName(program);
  const eligible = f.kind === 'FEEDBACK' && program ? (await attendeesOf(program)).length : null;
  return {
    id: f.id,
    kind: f.kind,
    name: f.name,
    intro: f.intro,
    status: statusOf(f),
    createdByName: f.createdByName,
    createdAt: f.createdAt,
    distributedAt: f.distributedAt,
    closeDate: f.closeDate,
    closedAt: f.closedAt,
    token: f.token,
    workshopId: f.workshopId,
    program,
    workshopName: linkedName, // שם הסדנה או התכנית המקושרת
    programKey: program ? `${program.type}:${program.id}` : '',
    copiedFromId: f.copiedFromId,
    responses: f._count.responses,
    eligible,
    responsePercent: eligible ? Math.round((f._count.responses / eligible) * 100) : null,
    canSeeResults: canSeeResults(f),
    items: f.items.map((i) => itemDto(i, linkedName)),
  };
}

/** צפייה בתוצאות: בעלי הרשאת ניהול, ויוצר הטופס (האפיון משאיר זאת פתוח) */
function canSeeResults(f: { createdById: number | null }) {
  const u = currentUser();
  return !!u && (MATRIX[u.role].forms >= LEVEL.MANAGE || (u.id > 0 && f.createdById === u.id));
}

async function load(id: number) {
  const f = await prisma.form.findUnique({ where: { id }, include });
  if (!f) throw notFound('הטופס');
  return f;
}

export async function listForms(filter: { kind?: string; status?: string; workshopId?: number }) {
  const rows = await prisma.form.findMany({ where: { kind: filter.kind, workshopId: filter.workshopId }, include, orderBy: { id: 'desc' } });
  const all = await Promise.all(rows.map(dto));
  return all.filter((f) => !filter.status || f.status === filter.status).map(({ items, ...rest }) => ({ ...rest, questions: items.filter((i) => isQuestion(i.type)).length }));
}

export const getForm = async (id: number) => dto(await load(id));

export const workshopOptions = () => prisma.workshop.findMany({ select: { id: true, name: true, kind: true }, orderBy: { id: 'desc' } });
export const programOptions = listPrograms;

export async function createForm(input: z.infer<typeof formSchema>) {
  const program = linkOfInput(input);
  if (input.kind === 'FEEDBACK' && !program) throw bad('משוב חייב להיות מקושר לאירוע או לתכנית', 'workshopId');
  await requireProgram(program);
  const items = await buildItems(input.kind, input.items);
  const u = currentUser();
  const f = await prisma.form.create({
    data: {
      kind: input.kind, name: input.name, intro: input.intro || null, closeDate: input.closeDate || null, ...linkColumns(program),
      createdById: u && u.id > 0 ? u.id : null, createdByName: u?.name ?? '', items: { create: items },
    },
  });
  return getForm(f.id);
}

export async function updateForm(id: number, input: z.infer<typeof formSchema>) {
  const f = await load(id);
  if (f.status !== 'DRAFT') throw new AppError(409, 'FORM_LOCKED', 'אחרי ההפצה אי אפשר לערוך את הטופס');
  if (input.kind !== f.kind) throw bad('אי אפשר לשנות את סוג הטופס', 'kind');
  const program = linkOfInput(input);
  if (f.kind === 'FEEDBACK' && !program) throw bad('משוב חייב להיות מקושר לאירוע או לתכנית', 'workshopId');
  await requireProgram(program);
  const items = await buildItems(f.kind, input.items);
  await prisma.$transaction([
    prisma.formItem.deleteMany({ where: { formId: id } }),
    prisma.form.update({ where: { id }, data: { name: input.name, intro: input.intro || null, closeDate: input.closeDate || null, ...linkColumns(program), items: { create: items } } }),
  ]);
  return getForm(id);
}

export async function distribute(id: number) {
  const f = await load(id);
  if (f.status !== 'DRAFT') throw new AppError(409, 'FORM_LOCKED', 'הטופס כבר הופץ');
  if (!f.items.some((i) => isQuestion(i.type))) throw new AppError(409, 'NO_QUESTIONS', 'אי אפשר להפיץ טופס בלי שאלות');
  if (f.closeDate && f.closeDate < todayDateOnly()) throw new AppError(409, 'CLOSE_DATE_PASSED', 'תאריך הסגירה כבר עבר');
  await prisma.form.update({ where: { id }, data: { status: 'OPEN', distributedAt: new Date(), token: crypto.randomBytes(18).toString('base64url') } });
  return getForm(id);
}

// ---------- הפצה דרך המערכת ----------

export const AUDIENCES = ['PROGRAM', 'ACTIVE', 'STUDY_CLUB'] as const;
export const sendSchema = z.object({
  audiences: z.array(z.enum(AUDIENCES)).min(1, 'יש לבחור למי להפיץ'),
  message: text(2000).min(1, 'יש לנסח את הודעת ההפצה'), // אין נוסח ברירת מחדל
});

const formLink = (token: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/form/${token}`;

/** שליחת הטופס שבהפצה לנמענים שנבחרו. מי שכבר ענה לא מקבל שוב. ההודעות נשמרות בתיבת היוצאות */
export async function sendForm(id: number, input: z.infer<typeof sendSchema>) {
  const f = await load(id);
  if (statusOf(f) !== 'OPEN' || !f.token) throw new AppError(409, 'NOT_OPEN', 'אפשר לשלוח רק טופס שנמצא בהפצה');
  const program = programOf(f);
  const ids = new Set<number>();
  for (const a of input.audiences) {
    const members = a === 'PROGRAM' ? (program ? await enrolledIn(program) : []) : a === 'ACTIVE' ? await activeMembers() : await studyClubMembers();
    members.forEach((m) => ids.add(m));
  }
  const answered = new Set((await prisma.formResponse.findMany({ where: { formId: id }, select: { memberId: true } })).map((r) => r.memberId));
  const link = formLink(f.token);
  let sent = 0, skipped = 0;
  for (const memberId of ids) {
    if (answered.has(memberId)) continue;
    const row = await sendToMember({
      memberId, templateKey: 'forms.distribution', vars: { קישור: link }, bodyOverride: input.message,
      appendLine: input.message.includes('{{קישור}}') ? undefined : `למילוי: ${link}`,
      related: { type: 'FORM', id },
    });
    if (row && row.status !== 'SKIPPED') sent += 1; else skipped += 1;
  }
  return { recipients: ids.size - [...ids].filter((m) => answered.has(m)).length, sent, skipped, alreadyAnswered: [...ids].filter((m) => answered.has(m)).length };
}

export async function close(id: number) {
  const f = await load(id);
  if (statusOf(f) !== 'OPEN') throw new AppError(409, 'NOT_OPEN', 'אפשר לנעול רק טופס שנמצא בהפצה');
  await prisma.form.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
  return getForm(id);
}

/** קישור שאלון לאירוע אפשרי גם אחרי שנסגר. משוב נשאר קשור לאירוע שלו אחרי ההפצה */
export async function link(id: number, input: LinkInput) {
  const f = await load(id);
  const program = linkOfInput(input);
  if (f.kind === 'FEEDBACK' && (!program || f.status !== 'DRAFT')) throw new AppError(409, 'FEEDBACK_LINK', 'אי אפשר לשנות את הקישור של משוב שהופץ, או להסיר אותו');
  await requireProgram(program);
  await prisma.form.update({ where: { id }, data: linkColumns(program) });
  return getForm(id);
}

export async function copy(id: number, input: z.infer<typeof copySchema>) {
  const f = await load(id);
  return createForm({
    kind: f.kind as 'SURVEY' | 'FEEDBACK',
    name: input.name,
    intro: f.intro,
    closeDate: null,
    workshopId: input.workshopId ?? null,
    programType: input.programType ?? null,
    programId: input.programId ?? null,
    items: f.items.map((i) => ({
      type: i.type as ItemInput['type'], text: i.text, description: i.description, required: i.required, options: parseOptions(i.options), maxRating: i.maxRating,
      showIf: i.showIfPosition === null ? null : { index: i.showIfPosition, value: i.showIfValue! }, bankQuestionId: i.bankQuestionId,
    })),
  }).then(async (created) => {
    await prisma.form.update({ where: { id: created.id }, data: { copiedFromId: id } });
    return getForm(created.id);
  });
}

// ---------- תוצאות ----------

const average = (nums: number[]) => (nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null);

function summarize(type: string, options: string[], values: unknown[]) {
  if (type === 'NUMBER' || type === 'STARS') return { average: average(values as number[]), counts: countBy((values as number[]).map(String)), texts: [] };
  if (['RADIO', 'CHECKBOX', 'VERBAL'].includes(type)) {
    const counts = countBy(values.flatMap((v) => (Array.isArray(v) ? v : [v])) as string[]);
    return { average: null, counts: Object.fromEntries(options.map((o) => [o, counts[o] ?? 0])), texts: [] };
  }
  return { average: null, counts: {}, texts: values as string[] };
}
const countBy = (vals: string[]) => vals.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});

export async function results(id: number) {
  const f = await load(id);
  if (!canSeeResults(f)) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לצפות בתוצאות הטופס');
  const responses = await prisma.formResponse.findMany({ where: { formId: id }, include: { answers: true, member: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { submittedAt: 'asc' } });
  const questions = f.items.filter((i) => isQuestion(i.type));
  const linkedName = await programName(programOf(f));
  return {
    form: await dto(f),
    byQuestion: questions.map((q) => {
      const values = responses.flatMap((r) => r.answers.filter((a) => a.itemId === q.id).map((a) => JSON.parse(a.value) as unknown));
      return { itemId: q.id, text: resolve(q.text, linkedName), type: q.type, answered: values.length, ...summarize(q.type, parseOptions(q.options), values) };
    }),
    byMember: responses.map((r) => ({
      memberId: r.member.id,
      memberName: `${r.member.firstName} ${r.member.lastName}`,
      submittedAt: r.submittedAt,
      answers: Object.fromEntries(r.answers.map((a) => [a.itemId, JSON.parse(a.value) as unknown])),
    })),
  };
}

// ---------- מאגר שאלות למשובים ----------

export async function listBank() {
  const rows = await prisma.bankQuestion.findMany({
    include: { items: { select: { form: { select: { id: true, name: true, workshopId: true, programType: true, programId: true } }, _count: { select: { answers: true } } } } },
    orderBy: [{ category: 'asc' }, { id: 'asc' }],
  });
  const names = new Map<string, string | null>();
  for (const q of rows) for (const i of q.items) { const p = programOf(i.form); if (p) names.set(`${p.type}:${p.id}`, names.get(`${p.type}:${p.id}`) ?? await programName(p)); }
  const nameOf = (f: { workshopId: number | null; programType: string | null; programId: number | null }) => { const p = programOf(f); return p ? names.get(`${p.type}:${p.id}`) ?? null : null; };
  return rows.map((q) => ({
    id: q.id, category: q.category, text: q.text, type: q.type, options: parseOptions(q.options), maxRating: q.maxRating,
    forms: q.items.map((i) => ({ id: i.form.id, name: i.form.name, workshopName: nameOf(i.form) })),
    answers: q.items.reduce((n, i) => n + i._count.answers, 0),
  }));
}

export async function createBankQuestion(input: z.infer<typeof bankQuestionSchema>) {
  const q = await prisma.bankQuestion.create({ data: { category: input.category, text: input.text, type: input.type, ...shapeOf(input.type, input.options, input.maxRating, 'options') } });
  return { id: q.id };
}

/** שאלה שהתקבלו עליה תשובות לא נמחקת. ארכיון הוא עדיין רעיון פתוח באפיון */
export async function deleteBankQuestion(id: number) {
  const answers = await prisma.formAnswer.count({ where: { item: { bankQuestionId: id } } });
  if (answers) throw new AppError(409, 'HAS_ANSWERS', 'אי אפשר למחוק שאלה שהתקבלו עליה תשובות');
  const used = await prisma.formItem.count({ where: { bankQuestionId: id } });
  if (used) throw new AppError(409, 'IN_USE', 'השאלה כלולה בטופס קיים. הסירו אותה מהטופס לפני המחיקה');
  await prisma.bankQuestion.delete({ where: { id } }).catch(() => { throw notFound('השאלה'); });
  return { ok: true };
}

/** השוואה בין התשובות לאותה שאלה במשובים שונים, עם סינון לפי משובים */
export async function compareBankQuestion(id: number, formIds?: number[]) {
  const q = await prisma.bankQuestion.findUnique({ where: { id } });
  if (!q) throw notFound('השאלה');
  const items = await prisma.formItem.findMany({
    where: { bankQuestionId: id, ...(formIds?.length ? { formId: { in: formIds } } : {}) },
    include: { answers: true, form: true },
    orderBy: { formId: 'asc' },
  });
  const names = new Map<number, string | null>();
  for (const i of items) names.set(i.formId, await programName(programOf(i.form)));
  return {
    question: { id: q.id, text: q.text, type: q.type },
    forms: items.filter((i) => canSeeResults(i.form)).map((i) => ({
      formId: i.formId, formName: i.form.name, workshopName: names.get(i.formId) ?? null, distributedAt: i.form.distributedAt, answered: i.answers.length,
      ...summarize(q.type, parseOptions(q.options), i.answers.map((a) => JSON.parse(a.value) as unknown)),
    })),
  };
}

// ---------- מענה ציבורי: מזדהים בטלפון ----------

async function loadByToken(token: string) {
  const f = await prisma.form.findUnique({ where: { token }, include });
  if (!f) throw notFound('הטופס');
  return f;
}

export async function publicInfo(token: string) {
  const f = await loadByToken(token);
  // תאריך הסגירה: ידנית (הכפתור) לפי רגע הנעילה, או לפי התאריך שנקבע בטופס
  const closedOn = f.closedAt ? toDateOnly(f.closedAt) : statusOf(f) === 'CLOSED' ? f.closeDate : null;
  return { name: f.name, kind: f.kind, open: statusOf(f) === 'OPEN', closedOn };
}

/** מזהה את המשיב לפי טלפון, ובודק שהטופס פתוח, שהוא רשאי לענות ושעוד לא ענה */
async function identify(f: FormRow, phone: string) {
  if (statusOf(f) !== 'OPEN') throw new AppError(409, 'FORM_CLOSED', 'הטופס סגור לתגובות');
  let members = await prisma.member.findMany({ where: { phoneNormalized: normalizePhone(phone) }, select: { id: true, firstName: true } });
  if (!members.length) throw new AppError(404, 'UNKNOWN_PHONE', 'לא מצאנו חבר עם מספר הטלפון הזה');
  if (f.kind === 'FEEDBACK') {
    const program = programOf(f);
    const attended = new Set(program ? await attendeesOf(program) : []);
    members = members.filter((m) => attended.has(m.id));
    if (!members.length) throw new AppError(403, 'NOT_PARTICIPANT', 'המשוב מיועד רק למי שהשתתף');
  }
  const answered = new Set((await prisma.formResponse.findMany({ where: { formId: f.id, memberId: { in: members.map((m) => m.id) } }, select: { memberId: true } })).map((r) => r.memberId));
  const member = members.find((m) => !answered.has(m.id));
  if (!member) throw new AppError(409, 'ALREADY_ANSWERED', `כבר מילאת ${f.kind === 'FEEDBACK' ? 'משוב' : 'שאלון'} זה, תודה!`);
  return member;
}

export async function publicOpen(token: string, phone: string) {
  const f = await loadByToken(token);
  const member = await identify(f, phone);
  const linkedName = await programName(programOf(f));
  return {
    firstName: member.firstName,
    name: f.name,
    intro: f.intro,
    items: f.items.map((i) => {
      const { template: _t, bankQuestionId: _b, ...rest } = itemDto(i, linkedName);
      return rest;
    }),
  };
}

function checkValue(item: FormRow['items'][number], value: unknown): unknown {
  const options = parseOptions(item.options);
  const field = `answers.${item.id}`;
  if (item.type === 'SHORT' || item.type === 'LONG') {
    if (typeof value !== 'string') throw bad('תשובה לא תקינה', field);
    return value.trim() || undefined;
  }
  if (item.type === 'RADIO' || item.type === 'VERBAL') {
    if (typeof value !== 'string' || !options.includes(value)) throw bad('יש לבחור אחת מהאפשרויות', field);
    return value;
  }
  if (item.type === 'CHECKBOX') {
    if (!Array.isArray(value) || value.some((v) => !options.includes(v as string))) throw bad('יש לבחור מהאפשרויות', field);
    return value.length ? [...new Set(value)] : undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > item.maxRating!) throw bad(`יש לדרג בין 1 ל-${item.maxRating}`, field);
  return value;
}

export async function publicSubmit(token: string, input: z.infer<typeof submitSchema>) {
  const f = await loadByToken(token);
  const member = await identify(f, input.phone);
  const given = new Map(input.answers.map((a) => [a.itemId, a.value]));
  const accepted = new Map<number, unknown>(); // לפי position
  const rows: { itemId: number; value: string }[] = [];
  const fields: Record<string, string> = {};

  for (const item of f.items) {
    if (!isQuestion(item.type)) continue;
    if (item.showIfPosition !== null) {
      const parent = accepted.get(item.showIfPosition);
      const shown = Array.isArray(parent) ? parent.includes(item.showIfValue) : parent === item.showIfValue;
      if (!shown) continue; // שאלה שלא הוצגה: לא נדרשת ולא נשמרת
    }
    const value = given.has(item.id) ? checkValue(item, given.get(item.id)) : undefined;
    if (value === undefined) {
      if (item.required) fields[`answers.${item.id}`] = 'שאלת חובה';
      continue;
    }
    accepted.set(item.position, value);
    rows.push({ itemId: item.id, value: JSON.stringify(value) });
  }
  if (Object.keys(fields).length) throw new AppError(400, 'VALIDATION', 'יש לענות על כל שאלות החובה', { fields });

  await prisma.formResponse.create({ data: { formId: f.id, memberId: member.id, answers: { create: rows } } }); // כפילות נחסמת גם באינדקס ייחודי
  return { ok: true };
}
