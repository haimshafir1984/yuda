/** שיתופי פעולה של המחלקה הסוציאלית (תיעוד פנימי בלבד), וריכוז האירועים הסוציאליים */
import { z } from 'zod';
import { prisma } from '../db';
import { notFound } from '../errors';
import { todayDateOnly } from '../lib/dates';

export const PARTNERSHIP_METHODS = { MEETING: 'פגישה', PHONE: 'טלפון', MESSAGE: 'הודעה' } as const;

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const partnershipSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין את שם המענה').max(200),
  createdByName: z.string().trim().min(1, 'יש להזין את יוצר השת"פ').max(100),
  createdDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין').optional(),
  method: z.enum(['MEETING', 'PHONE', 'MESSAGE'], { errorMap: () => ({ message: 'יש לבחור את אופן יצירת השת"פ' }) }),
  meetingOurs: opt(500),
  meetingTheirs: opt(500),
  meetingPlace: opt(200),
  meetingSummary: opt(4000),
  essence: opt(8000),
  howToRefer: opt(4000),
  suitableFor: opt(4000),
  contacts: z.array(z.object({ name: z.string().trim().min(1, 'יש להזין שם').max(100), role: opt(100), phone: opt(30), email: opt(200) })).max(20).default([]),
});
type Input = z.infer<typeof partnershipSchema>;

/** פרטי פגישה נשמרים רק כשהשת"פ נוצר בפגישה */
const data = ({ contacts: _c, createdDate, ...i }: Input) => ({
  ...i,
  createdDate: createdDate ?? todayDateOnly(),
  ...(i.method === 'MEETING' ? {} : { meetingOurs: null, meetingTheirs: null, meetingPlace: null, meetingSummary: null }),
});

const include = { contacts: { orderBy: { id: 'asc' as const } } };

export const listPartnerships = () => prisma.partnership.findMany({ include, orderBy: { name: 'asc' } });

export const createPartnership = (input: Input) => prisma.partnership.create({ data: { ...data(input), contacts: { create: input.contacts } }, include });

export async function updatePartnership(id: number, input: Input) {
  if (!(await prisma.partnership.findUnique({ where: { id } }))) throw notFound('שיתוף הפעולה');
  return prisma.partnership.update({ where: { id }, data: { ...data(input), contacts: { deleteMany: {}, create: input.contacts } }, include });
}

/** כל הסדנאות והאירועים שסוגם "סדנה / אירוע סוציאלי" */
export async function socialEvents() {
  const rows = await prisma.workshop.findMany({
    where: { activityType: 'SOCIAL' },
    include: { sessions: { orderBy: { date: 'asc' } }, _count: { select: { registrations: { where: { status: 'ACTIVE' } } } } },
    orderBy: { id: 'desc' },
  });
  return rows.map((w) => ({
    id: w.id, kind: w.kind, name: w.name, status: w.status, socialType: w.socialType,
    firstDate: w.sessions[0]?.date ?? null, sessions: w.sessions.length, registered: w._count.registrations,
  }));
}
