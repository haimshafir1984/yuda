import { prisma } from '../db';
import { notFound } from '../errors';
import { toDateOnly } from '../lib/dates';

/** "הסרה" של תכניות: הרשומה וכל מה שתחתיה נשמרים, ורק לא מופיעים ברשימות ובאתר */
type Row = { id: number; name?: string; date?: Date };
type Table = {
  findUnique(a: object): Promise<Row | null>;
  findMany(a: object): Promise<Row[]>;
  update(a: object): Promise<unknown>;
};

export const REMOVABLE = {
  series: () => prisma.studySeries,
  programs: () => prisma.seriesProgram,
  soon: () => prisma.soonCard,
  scholarships: () => prisma.scholarshipCycle,
  mutual: () => prisma.mutualCycle,
  shabbat: () => prisma.shabbatMeal,
};
export type Kind = keyof typeof REMOVABLE;
const table = (kind: Kind) => REMOVABLE[kind]() as unknown as Table;

export async function listRemoved(kind: Kind) {
  const rows = await table(kind).findMany({ where: { hiddenAt: { not: null } }, orderBy: { id: 'desc' } });
  return rows.map((r) => ({ id: r.id, name: r.name ?? `סעודת שבת ${toDateOnly(r.date!)!.split('-').reverse().join('/')}` }));
}

export async function setRemoved(kind: Kind, id: number, removed: boolean) {
  if (!(await table(kind).findUnique({ where: { id } }))) throw notFound('הרשומה');
  await table(kind).update({ where: { id }, data: { hiddenAt: removed ? new Date() : null } });
  return { ok: true };
}
