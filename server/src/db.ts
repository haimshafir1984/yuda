import { PrismaClient } from '@prisma/client';

/**
 * חברים וסדנאות ש"הוסרו" (hiddenAt) לא מופיעים בשום רשימה או ספירה, וגם לא ההרשמות שלהם.
 * תכניות שהוסרו (סדרות, מחזורים, "בקרוב", סעודות שבת) יוצאות מהרשימות שלהן בלבד; הנתונים שמתחתן נספרים כרגיל.
 * מסננים במקום אחד כדי שלא יישכח מסך. שליפה לפי מזהה (findUnique) לא מסוננת, ומי שמציין hiddenAt בתנאי מקבל אותם.
 */
type Args = { where?: Record<string, unknown> };
const LISTING = ['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'groupBy', 'aggregate'];

const own = (args: Args) => (args.where && 'hiddenAt' in args.where ? args : { ...args, where: { ...args.where, hiddenAt: null } });
const ofRegistration = (args: Args) => ({
  ...args,
  where: { ...args.where, AND: [...[args.where?.AND ?? []].flat(), { member: { hiddenAt: null }, workshop: { hiddenAt: null } }] },
});
const filter = (change: (args: Args) => Args) => ({
  $allOperations({ operation, args, query }: { operation: string; args: unknown; query: (a: never) => Promise<unknown> }) {
    return query((LISTING.includes(operation) ? change((args ?? {}) as Args) : args) as never);
  },
});

// הטיפוס נשאר PrismaClient: ההרחבה לא משנה את מה שמוחזר, רק את התנאים
export const prisma = new PrismaClient().$extends({
  query: {
    member: filter(own), workshop: filter(own), registration: filter(ofRegistration),
    studySeries: filter(own), seriesProgram: filter(own), soonCard: filter(own), scholarshipCycle: filter(own), mutualCycle: filter(own), shabbatMeal: filter(own),
  },
}) as unknown as PrismaClient;
