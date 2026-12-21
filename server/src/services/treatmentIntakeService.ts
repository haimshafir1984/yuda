/** אינטייק לשפ"ח. כתב הוויתור נחתם מחוץ למערכת ומועלה כקובץ, עד לחיבור חתימה דיגיטלית */
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, saveFile } from '../files/fileStore';

export const INTAKE_STATUSES = { DRAFT: 'טיוטה', PENDING: 'ממתין לאישור שפ"ח', CONNECTED: 'מחובר לכרטיס שפ"ח', NOT_APPROVED: 'לא אושר שפ"ח' } as const;
/** רשימת קופות החולים לבחירה. אפשר גם לציין שאין קופה */
export const HMO_OPTIONS = ['כללית', 'מכבי', 'מאוחדת', 'לאומית', 'לא חבר/ה בשום קופה'] as const;
export const INTAKE_FORMATS = { FACE: 'פרונטלי', ZOOM: 'זום' } as const;
export const INTAKE_TEXT_FIELDS = {
  familyBackground: 'רקע אישי משפחתי',
  physicalHealth: 'מצב בריאות פיזי',
  mentalHealth: 'מצב בריאות נפשי (לפרט טיפול פסיכיאטרי אם יש)',
  therapyHistory: 'היסטוריית טיפול פסיכולוגי וכדומה',
  sexualAbuse: 'רקע של פגיעה מינית?',
  selfHarm: 'רקע של פגיעה עצמית?',
  activeAddiction: 'התמכרות פעילה?',
  referralReason: 'סיבת הפנייה הנוכחית',
  therapistRequests: 'בקשות מיוחדות לבחירת המטפל (מגדר, התמחות)',
  notes: 'הערות עו"ס',
} as const;

const text = z.string().trim().max(6000).nullish().transform((v) => v || null);
const shape = Object.fromEntries(Object.keys(INTAKE_TEXT_FIELDS).map((k) => [k, text])) as Record<keyof typeof INTAKE_TEXT_FIELDS, typeof text>;

export const intakeSchema = z.object({
  memberId: z.number({ required_error: 'יש לבחור חבר' }).int(),
  socialWorker: z.string().trim().min(1, 'יש לבחור עו"סית').max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'יש להזין תאריך'),
  format: z.enum(['FACE', 'ZOOM'], { errorMap: () => ({ message: 'יש לבחור את פורמט הפגישה' }) }),
  niDisability: z.boolean().nullish(),
  rehabBasket: z.boolean().nullish(),
  hmo: z.string().trim().max(60).nullish().transform((v) => v || null),
  ...shape,
});
/** draft: נשמר כטיוטה ואפשר להמשיך לערוך. שמירה רגילה מסיימת את האינטייק ונועלת אותו לעריכה */
export const intakeSaveSchema = intakeSchema.extend({ draft: z.boolean().optional() });
export const intakeStatusSchema = z.object({ status: z.enum(['PENDING', 'NOT_APPROVED']) });

const include = { member: true, files: { orderBy: { id: 'asc' as const } } };
async function load(id: number) {
  const row = await prisma.treatmentIntake.findUnique({ where: { id }, include });
  if (!row) throw notFound('האינטייק');
  return row;
}

/** פרטים שחסרים בכרטיס החבר: המערכת מציעה להשלים אותם */
const missingOf = (m: { nationalId: string | null; birthYear: number | null; gender: string | null; maritalStatus: string | null; email: string | null }) =>
  [[m.nationalId, 'תעודת זהות'], [m.birthYear, 'שנת לידה'], [m.gender, 'מגדר'], [m.maritalStatus, 'מצב משפחתי'], [m.email, 'מייל']].filter(([v]) => !v).map(([, label]) => label as string);

const dto = (r: Awaited<ReturnType<typeof load>>) => {
  const { member, files, createdAt, updatedAt, ...rest } = r;
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    memberName: `${member.firstName} ${member.lastName}`,
    member: { phone: member.phone, email: member.email, nationalId: member.nationalId, birthYear: member.birthYear, gender: member.gender, maritalStatus: member.maritalStatus, childrenCount: member.childrenCount },
    missingMemberFields: missingOf(member),
    files: files.map(fileDto),
  };
};

export const intakeMeta = { statuses: INTAKE_STATUSES, formats: INTAKE_FORMATS, textFields: INTAKE_TEXT_FIELDS, hmoOptions: HMO_OPTIONS };

export async function listIntakes(filter: { memberId?: number; status?: string }) {
  const rows = await prisma.treatmentIntake.findMany({ where: { memberId: filter.memberId, status: filter.status }, include, orderBy: [{ date: 'desc' }, { id: 'desc' }] });
  return rows.map(dto).map((r) => ({ id: r.id, memberId: r.memberId, memberName: r.memberName, socialWorker: r.socialWorker, date: r.date, status: r.status, treatmentId: r.treatmentId, hasWaiver: r.files.some((f) => f.category === 'INTAKE_WAIVER') }));
}
export const getIntake = async (id: number) => dto(await load(id));

export async function createIntake(input: z.infer<typeof intakeSaveSchema>) {
  if (!(await prisma.member.findUnique({ where: { id: input.memberId } }))) throw notFound('החבר');
  const { draft, ...data } = input;
  const row = await prisma.treatmentIntake.create({ data: { ...data, status: draft ? 'DRAFT' : 'PENDING' } });
  return getIntake(row.id);
}

export async function updateIntake(id: number, input: z.infer<typeof intakeSaveSchema>) {
  const row = await load(id);
  if (row.status !== 'DRAFT') throw new AppError(409, 'INTAKE_LOCKED', 'האינטייק נשמר ונעול לעריכה. אפשר לעדכן עד השמירה הרגילה בלבד');
  if (row.memberId !== input.memberId) throw new AppError(409, 'MEMBER_LOCKED', 'אי אפשר להעביר אינטייק לחבר אחר');
  const { draft, ...data } = input;
  // שמירה רגילה סוגרת את הטיוטה: האינטייק ממתין לאישור שפ"ח ונעול לעריכה
  await prisma.treatmentIntake.update({ where: { id }, data: { ...data, status: draft ? 'DRAFT' : 'PENDING' } });
  return getIntake(id);
}

export async function setIntakeStatus(id: number, status: 'PENDING' | 'NOT_APPROVED') {
  const row = await load(id);
  if (row.status === 'DRAFT') throw new AppError(409, 'INTAKE_DRAFT', 'האינטייק עדיין טיוטה. יש לשמור אותו שמירה רגילה');
  if (row.status === 'CONNECTED') throw new AppError(409, 'INTAKE_CONNECTED', 'האינטייק כבר מחובר לכרטיס שפ"ח');
  await prisma.treatmentIntake.update({ where: { id }, data: { status } });
  return getIntake(id);
}

export async function addWaiver(id: number, data: unknown, name: string) {
  await load(id);
  await saveFile({ data, name, category: 'INTAKE_WAIVER', intakeId: id, uploadedBy: currentActorName() });
  return getIntake(id);
}
