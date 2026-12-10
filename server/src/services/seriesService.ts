/**
 * תכנית סדרה: תכנית גג שתחתיה מפגשים, מנוהלת ע"י אחד מחברי החצר (למשל "החצר של יודית").
 * המפגשים הם אירועים וסדנאות רגילים שסומנו כשייכים לתכנית (activityType = SERIES, seriesName = שם התכנית).
 */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { toDateOnly } from '../lib/dates';

const name = z.string().trim().min(1, 'יש להזין שם לתכנית').max(120);
const memberId = z.number().int().positive().nullable();
export const seriesCreateSchema = z.object({ name, coordinatorMemberId: memberId.optional() });
export const seriesUpdateSchema = z.object({ name: name.optional(), coordinatorMemberId: memberId.optional(), active: z.boolean().optional() });

const include = { coordinator: { select: { id: true, firstName: true, lastName: true, phone: true } } };
type Row = NonNullable<Awaited<ReturnType<typeof load>>>;
const load = (id: number) => prisma.seriesProgram.findUnique({ where: { id }, include });

const view = (p: Row) => ({
  id: p.id,
  name: p.name,
  active: p.active,
  coordinator: p.coordinator ? { id: p.coordinator.id, fullName: `${p.coordinator.firstName} ${p.coordinator.lastName}`, phone: p.coordinator.phone } : null,
});

async function assertFree(newName: string, exceptId?: number) {
  const other = await prisma.seriesProgram.findUnique({ where: { name: newName } });
  if (other && other.id !== exceptId) throw new AppError(409, 'DUPLICATE', 'כבר קיימת תכנית סדרה בשם זה');
}

async function assertMember(id: number | null | undefined) {
  if (id && !(await prisma.member.findUnique({ where: { id }, select: { id: true } }))) throw notFound('החבר');
}

export async function listSeries() {
  const [programs, counts] = await Promise.all([
    prisma.seriesProgram.findMany({ include, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    prisma.workshop.groupBy({ by: ['seriesName'], where: { activityType: 'SERIES' }, _count: { _all: true } }),
  ]);
  return programs.map((p) => ({ ...view(p), eventsCount: counts.find((c) => c.seriesName === p.name)?._count._all ?? 0 }));
}

export async function seriesDetail(id: number) {
  const p = await load(id);
  if (!p) throw notFound('התכנית');
  const events = await prisma.workshop.findMany({
    where: { activityType: 'SERIES', seriesName: p.name },
    include: { sessions: { orderBy: { date: 'asc' } }, _count: { select: { registrations: { where: { status: 'ACTIVE' } } } } },
  });
  return {
    ...view(p),
    events: events
      .map((w) => ({ id: w.id, name: w.name, kind: w.kind, status: w.status, firstDate: toDateOnly(w.sessions[0]?.date), sessions: w.sessions.length, participants: w._count.registrations }))
      // אירוע בלי תאריך בסוף
      .sort((a, b) => (a.firstDate ?? '9999').localeCompare(b.firstDate ?? '9999') || a.id - b.id),
  };
}

export async function createSeries(input: z.infer<typeof seriesCreateSchema>) {
  await assertFree(input.name);
  await assertMember(input.coordinatorMemberId);
  const p = await prisma.seriesProgram.create({ data: { name: input.name, coordinatorMemberId: input.coordinatorMemberId ?? null } });
  return seriesDetail(p.id);
}

export async function updateSeries(id: number, input: z.infer<typeof seriesUpdateSchema>) {
  const p = await load(id);
  if (!p) throw notFound('התכנית');
  if (input.name) await assertFree(input.name, id);
  await assertMember(input.coordinatorMemberId);
  await prisma.$transaction([
    prisma.seriesProgram.update({ where: { id }, data: input }),
    // האירועים מקושרים לפי שם, ולכן שינוי שם עובר גם אליהם
    ...(input.name && input.name !== p.name ? [prisma.workshop.updateMany({ where: { seriesName: p.name }, data: { seriesName: input.name } })] : []),
  ]);
  return seriesDetail(id);
}
