import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { parseDateOnly, toDateOnly, todayDateOnly } from '../lib/dates';

/** "תקופת ניסיון" לפי האפיון: חבר עם בעיית התנהלות יכול להשתתף רק בפעילות אחת מוגדרת. כניסה ויציאה ידניות */

const text = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);
export const probationSchema = z.object({
  workshopId: z.number().int().nullable().optional(),
  seriesName: text(120),
  activityText: text(300),
  note: text(2000),
});
export const probationNoteSchema = z.object({ text: z.string().trim().min(1, 'יש לכתוב הערה').max(2000) });
export const probationEndSchema = z.object({ note: text(2000) });

type Db = Prisma.TransactionClient | typeof prisma;
export const openProbation = (db: Db, memberId: number) => db.memberProbation.findFirst({ where: { memberId, endedAt: null } });

/** חוסם כל פעילות חוץ מזו שהוגדרה. בלי workshop (מלגות, צא ולמד, סעודות): תמיד חסום */
export async function assertNotOnProbation(db: Db, memberId: number, workshopId?: number) {
  const p = await openProbation(db, memberId);
  if (!p) return;
  if (workshopId !== undefined) {
    if (p.workshopId === workshopId) return;
    if (p.seriesName && (await db.workshop.findUnique({ where: { id: workshopId }, select: { seriesName: true } }))?.seriesName === p.seriesName) return;
  }
  throw new AppError(403, 'PROBATION', 'החבר בתקופת ניסיון, ויכול להשתתף רק בפעילות שהוגדרה לו');
}

/** הפעילויות שאפשר לבחור: סדנאות ואירועים פעילים כרגע, ותכניות סדרה פעילות */
async function options() {
  const [workshops, series] = await Promise.all([
    prisma.workshop.findMany({ where: { status: { in: ['PUBLISHED', 'ONGOING'] } }, select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } }),
    prisma.seriesProgram.findMany({ where: { active: true }, select: { name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { workshops, series: series.map((s) => s.name) };
}

async function mustMember(id: number) {
  const m = await prisma.member.findUnique({ where: { id } });
  if (!m) throw notFound('החבר');
  return m;
}

export async function listProbations(memberId: number) {
  await mustMember(memberId);
  const rows = await prisma.memberProbation.findMany({ where: { memberId }, include: { notes: { orderBy: { createdAt: 'asc' } } }, orderBy: { id: 'desc' } });
  const ids = rows.flatMap((r) => (r.workshopId ? [r.workshopId] : []));
  const names = new Map((await prisma.workshop.findMany({ where: { id: { in: ids }, hiddenAt: undefined }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
  const open = rows.find((r) => !r.endedAt);
  // הרשמות קיימות לא מבוטלות אוטומטית (לא נאמר באפיון). מציגים אותן כדי שאיש צוות יחליט
  const others = open
    ? (await prisma.registration.findMany({
        where: { memberId, status: 'ACTIVE', workshop: { status: { notIn: ['FINISHED', 'CANCELLED'] } } },
        include: { workshop: { select: { id: true, name: true, seriesName: true } } },
      })).filter((r) => r.workshopId !== open.workshopId && !(open.seriesName && r.workshop.seriesName === open.seriesName)).map((r) => ({ id: r.workshop.id, name: r.workshop.name }))
    : [];
  return {
    items: rows.map((r) => ({
      id: r.id,
      startDate: toDateOnly(r.startDate),
      activity: r.workshopId ? names.get(r.workshopId) ?? '' : r.seriesName ? `תכנית סדרה: ${r.seriesName}` : r.activityText ?? '',
      note: r.note,
      startedBy: r.startedBy,
      endedAt: toDateOnly(r.endedAt),
      endedBy: r.endedBy,
      endNote: r.endNote,
      active: !r.endedAt,
      notes: r.notes.map((n) => ({ id: n.id, text: n.text, author: n.author, createdAt: n.createdAt })),
    })),
    otherRegistrations: others,
    options: await options(),
  };
}

export async function startProbation(memberId: number, input: z.infer<typeof probationSchema>) {
  const m = await mustMember(memberId);
  const bad = (message: string) => new AppError(400, 'VALIDATION', message, { fields: { activity: message } });
  if ([input.workshopId, input.seriesName, input.activityText].filter(Boolean).length !== 1) throw bad('יש לבחור פעילות אחת מהרשימה, או לכתוב אותה ידנית');
  if (m.status !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', 'תקופת ניסיון מוגדרת לחבר פעיל בלבד');
  if (await openProbation(prisma, memberId)) throw new AppError(409, 'ON_PROBATION', 'החבר כבר בתקופת ניסיון');
  if (input.workshopId && !(await prisma.workshop.findUnique({ where: { id: input.workshopId } }))) throw bad('הפעילות לא נמצאה');
  await prisma.memberProbation.create({
    data: {
      memberId,
      startDate: parseDateOnly(todayDateOnly()),
      workshopId: input.workshopId ?? null,
      seriesName: input.seriesName,
      activityText: input.activityText,
      note: input.note,
      startedBy: currentActorName(),
    },
  });
  return listProbations(memberId);
}

async function mustOpen(memberId: number, id: number) {
  const p = await prisma.memberProbation.findFirst({ where: { id, memberId } });
  if (!p) throw notFound('תקופת הניסיון');
  if (p.endedAt) throw new AppError(409, 'ENDED', 'תקופת הניסיון כבר הסתיימה');
}

export async function addProbationNote(memberId: number, id: number, note: string) {
  await mustOpen(memberId, id);
  await prisma.memberProbationNote.create({ data: { probationId: id, text: note, author: currentActorName() } });
  return listProbations(memberId);
}

export async function endProbation(memberId: number, id: number, note: string | null) {
  await mustOpen(memberId, id);
  await prisma.memberProbation.update({ where: { id }, data: { endedAt: new Date(), endedBy: currentActorName(), endNote: note } });
  return listProbations(memberId);
}
