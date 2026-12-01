/**
 * מתי מועמד הוא חבר שכבר קיים במערכת. טלפון משותף לבדו לא מספיק (בני משפחה, מכשיר משותף):
 * קבלה לכרטיס של אדם אחר היא תקלה חמורה יותר מכרטיס כפול, ולכן בספק נוצר כרטיס חדש ומוצגת התראה.
 */
import { prisma } from '../db';

export interface Identity {
  firstName: string;
  lastName: string;
  nationalId: string | null;
  phoneNormalized: string;
  email: string | null;
}

const nameKey = (p: Identity) => `${p.firstName} ${p.lastName}`.replace(/\s+/g, ' ').trim().toLowerCase();
const idKey = (id: string) => id.padStart(9, '0');

/** אותה ת"ז. כשלאחד מהם אין ת"ז: אותו שם, יחד עם אותו טלפון או מייל */
export function samePerson(a: Identity, b: Identity): boolean {
  if (a.nationalId && b.nationalId) return idKey(a.nationalId) === idKey(b.nationalId);
  if (nameKey(a) !== nameKey(b)) return false;
  return a.phoneNormalized === b.phoneNormalized || (!!a.email && !!b.email && a.email.toLowerCase() === b.email.toLowerCase());
}

/** linkedId: קישור קודם (מהבקשה הקודמת או מהרשומה). גם הוא מתקבל רק אם זה אותו אדם */
export async function findExistingMember(person: Identity, linkedId?: number | null) {
  const rows = await prisma.member.findMany({
    where: {
      OR: [
        { phoneNormalized: person.phoneNormalized },
        ...(person.nationalId ? [{ nationalId: person.nationalId }] : []),
        ...(person.email ? [{ email: person.email }] : []),
        ...(linkedId ? [{ id: linkedId }] : []),
      ],
    },
    orderBy: { id: 'asc' },
  });
  const matches = rows.filter((m) => samePerson(person, m));
  return matches.find((m) => !!person.nationalId && m.nationalId === person.nationalId) ?? matches.find((m) => m.id === linkedId) ?? matches[0] ?? null;
}

export async function sharedPhoneMember(phoneNormalized: string) {
  const m = await prisma.member.findFirst({ where: { phoneNormalized }, orderBy: { id: 'asc' } });
  return m && { id: m.id, fullName: `${m.firstName} ${m.lastName}` };
}
