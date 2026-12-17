/**
 * נתוני בדיקה לתרחישי הרשמה שנחסמים (מסך "כרגע אין אפשרות להירשם"). כל הנתונים בדויים.
 * הטלפונים רצים: 050-5550001 עד 050-5550012, והכול מסומן בשם "טסט" ו"בדיקה:" כדי שיהיה קל לזהות.
 * בטוח להרצה חוזרת: כל פריט נוצר רק אם אינו קיים, ואין מחיקה או דריסה.
 * הרצה: npm run seed:reg-tests -w server   (על המסד ש-DATABASE_URL מצביע אליו).
 * בשרת: seed.ts מריץ אותו כשמשתנה הסביבה SEED_REGISTRATION_TESTS=1.
 */
import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (days: number) => {
  const n = new Date();
  n.setDate(n.getDate() + days);
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};
const day = (days: number) => new Date(`${iso(days)}T00:00:00.000Z`);
const year = new Date().getFullYear();

type M = { n: number; first: string; last: string; gender: 'MALE' | 'FEMALE'; age: number };
const phoneOf = (n: number) => `050-555${String(n).padStart(4, '0')}`;

const MEMBERS: M[] = [
  { n: 1, first: 'טסט1', last: 'תקין (יכול להירשם)', gender: 'FEMALE', age: 25 },
  { n: 5, first: 'טסט5', last: 'לא עומד בתנאי סף', gender: 'MALE', age: 25 },
  { n: 6, first: 'טסט6', last: 'הגבלת רישום', gender: 'FEMALE', age: 25 },
  { n: 7, first: 'טסט7', last: 'אי הגעות חוזרות', gender: 'FEMALE', age: 25 },
  { n: 8, first: 'טסט8', last: 'הרשמה סגורה', gender: 'FEMALE', age: 25 },
  { n: 9, first: 'טסט9', last: 'כבר בהמתנה', gender: 'FEMALE', age: 25 },
  { n: 10, first: 'טסט10', last: 'המתנה סגורה', gender: 'FEMALE', age: 25 },
  { n: 12, first: 'טסט12', last: 'מצטרף להמתנה', gender: 'FEMALE', age: 25 },
];

async function member(m: M, phone = phoneOf(m.n)) {
  const phoneNormalized = phone.replace(/\D/g, '');
  const existing = await prisma.member.findFirst({ where: { phoneNormalized, firstName: m.first, lastName: m.last } });
  if (existing) return existing;
  return prisma.member.create({
    data: {
      firstName: m.first, lastName: m.last, gender: m.gender, phone, phoneNormalized, birthYear: year - m.age,
      status: 'ACTIVE', joinDate: day(-30), maritalStatus: 'SINGLE', childrenCount: 0,
    },
  });
}

type W = {
  name: string; status?: string; offset: number; open?: boolean; waitlist?: boolean;
  gender?: 'MALE' | 'FEMALE'; minAge?: number; maxAge?: number;
};
async function workshop(w: W) {
  const found = await prisma.workshop.findFirst({ where: { name: w.name } });
  if (found) return found;
  return prisma.workshop.create({
    data: {
      kind: 'WORKSHOP', name: w.name, subtitle: 'נתוני בדיקה בדויים', description: 'סדנה לבדיקת תרחישי הרשמה. נתונים בדויים.', facilitator: 'צוות בדיקות',
      format: 'SINGLE', status: w.status ?? 'PUBLISHED', registrationOpen: w.open ?? true, waitlistEnabled: w.waitlist ?? false,
      genderRestriction: w.gender ?? null, minAge: w.minAge ?? null, maxAge: w.maxAge ?? null, startTime: '18:00', endTime: '20:00',
      sessions: { create: [{ date: day(w.offset), startTime: '18:00', endTime: '20:00' }] },
    },
  });
}

export async function seedRegistrationTests(client: PrismaClient) {
  prisma = client;
  const people = new Map<number, Awaited<ReturnType<typeof member>>>();
  for (const m of MEMBERS) people.set(m.n, await member(m));
  // תרחיש 11: שני חברים עם אותו טלפון, והמערכת לא יודעת מי מהם
  await member({ n: 11, first: 'טסט11א', last: 'טלפון משותף', gender: 'FEMALE', age: 25 }, phoneOf(11));
  await member({ n: 11, first: 'טסט11ב', last: 'טלפון משותף', gender: 'MALE', age: 27 }, phoneOf(11));

  const open = await workshop({ name: 'בדיקה: סדנה פתוחה', offset: 14 });
  await workshop({ name: 'בדיקה: סדנה לנשים בלבד, גילאי 18 עד 30', offset: 15, gender: 'FEMALE', minAge: 18, maxAge: 30 });
  await workshop({ name: 'בדיקה: הרשמה סגורה, בלי רשימת המתנה', offset: 16, open: false, waitlist: false });
  const waiting = await workshop({ name: 'בדיקה: הרשמה סגורה, רשימת המתנה פתוחה', offset: 17, open: false, waitlist: true });

  // 6. הגבלת רישום: על הסדנה הפתוחה בלבד, כדי שלא יחסום אותו בשאר הבדיקות
  if (!(await prisma.memberRestriction.findFirst({ where: { memberId: people.get(6)!.id, workshopId: open.id, removedAt: null } })))
    await prisma.memberRestriction.create({ data: { memberId: people.get(6)!.id, workshopId: open.id, reason: 'בדיקה: הגבלת רישום' } });

  // 9. כבר ברשימת ההמתנה
  if (!(await prisma.waitlistEntry.findUnique({ where: { workshopId_memberId: { workshopId: waiting.id, memberId: people.get(9)!.id } } })))
    await prisma.waitlistEntry.create({ data: { workshopId: waiting.id, memberId: people.get(9)!.id, answers: '[]' } });

  // 7. אי הגעות חוזרות: שלוש סדנאות חד-פעמיות שהסתיימו, ו"לא הגיע" בכל אחת (הסף הוא 3)
  for (const [i, off] of [[1, -20], [2, -45], [3, -70]] as const) {
    const w = await workshop({ name: `בדיקה: סדנה קודמת ${i} (אי הגעה)`, status: 'FINISHED', offset: off, open: false });
    const session = await prisma.workshopSession.findFirstOrThrow({ where: { workshopId: w.id } });
    const memberId = people.get(7)!.id;
    const reg = (await prisma.registration.findFirst({ where: { memberId, workshopId: w.id } })) ?? (await prisma.registration.create({ data: { memberId, workshopId: w.id } }));
    if (!(await prisma.attendance.findUnique({ where: { registrationId_sessionId: { registrationId: reg.id, sessionId: session.id } } })))
      await prisma.attendance.create({ data: { registrationId: reg.id, sessionId: session.id, status: 'ABSENT' } });
  }

  console.log('נתוני בדיקת הרשמה מוכנים');
}

if (/seedRegistrationTests/.test(process.argv[1] ?? '')) {
  const own = new PrismaClient();
  seedRegistrationTests(own).then(() => own.$disconnect()).catch(async (e) => { console.error(e); await own.$disconnect(); process.exit(1); });
}
