/**
 * תכניות שאפשר לקשר אליהן שאלון או משוב: סדנה / אירוע, מחזור תכנית מלגות, סדרת צא ולמד, מחזור אלו לאלו.
 * סדנה נשמרת ב-workshopId (כך היה תמיד); האחרות ב-programType + programId.
 */
import { prisma } from '../db';
import { toDateOnly } from '../lib/dates';

export type ProgramType = 'WORKSHOP' | 'SCHOLARSHIP_CYCLE' | 'STUDY_SERIES' | 'MUTUAL_CYCLE';
export const OTHER_PROGRAMS = ['SCHOLARSHIP_CYCLE', 'STUDY_SERIES', 'MUTUAL_CYCLE'] as const;
export const PROGRAM_LABEL: Record<ProgramType, string> = {
  WORKSHOP: 'סדנה / אירוע', SCHOLARSHIP_CYCLE: 'מחזור תכנית מלגות', STUDY_SERIES: 'סדרת צא ולמד', MUTUAL_CYCLE: 'מחזור אלו לאלו',
};

export interface ProgramRef { type: ProgramType; id: number }
type FormLink = { workshopId: number | null; programType: string | null; programId: number | null };

/** הקישור של הטופס כמזהה אחד, או null */
export function programOf(f: FormLink): ProgramRef | null {
  if (f.workshopId) return { type: 'WORKSHOP', id: f.workshopId };
  if (f.programType && f.programId && (OTHER_PROGRAMS as readonly string[]).includes(f.programType)) return { type: f.programType as ProgramType, id: f.programId };
  return null;
}

/** מה לשמור בטופס לפי הקישור שנבחר */
export const linkColumns = (p: ProgramRef | null) =>
  !p ? { workshopId: null, programType: null, programId: null }
    : p.type === 'WORKSHOP' ? { workshopId: p.id, programType: null, programId: null }
      : { workshopId: null, programType: p.type, programId: p.id };

export async function programName(p: ProgramRef | null): Promise<string | null> {
  if (!p) return null;
  const where = { where: { id: p.id }, select: { name: true } };
  const row = p.type === 'WORKSHOP' ? await prisma.workshop.findUnique(where)
    : p.type === 'SCHOLARSHIP_CYCLE' ? await prisma.scholarshipCycle.findUnique(where)
      : p.type === 'STUDY_SERIES' ? await prisma.studySeries.findUnique(where)
        : await prisma.mutualCycle.findUnique(where);
  return row?.name ?? null;
}

/** חברים שנכחו בלפחות מפגש אחד של התכנית (הזכאים לענות על משוב) */
export async function attendeesOf(p: ProgramRef): Promise<number[]> {
  if (p.type === 'WORKSHOP') {
    return (await prisma.registration.findMany({ where: { workshopId: p.id, attendance: { some: { status: 'PRESENT' } } }, select: { memberId: true }, distinct: ['memberId'] })).map((r) => r.memberId);
  }
  if (p.type === 'SCHOLARSHIP_CYCLE') {
    return (await prisma.scholarshipParticipant.findMany({ where: { cycleId: p.id, attendance: { some: {} } }, select: { memberId: true } })).map((r) => r.memberId);
  }
  if (p.type === 'STUDY_SERIES') {
    return (await prisma.studySeriesRegistration.findMany({ where: { seriesId: p.id, status: 'APPROVED', attendance: { some: {} } }, select: { memberId: true } })).map((r) => r.memberId);
  }
  return (await prisma.mutualParticipant.findMany({ where: { cycleId: p.id, attendance: { some: {} } }, select: { memberId: true } })).map((r) => r.memberId);
}

/** כל המשתתפים בתכנית (נרשמים פעילים), גם מי שעוד לא נכח. אליהם מציעים להפיץ שאלון */
export async function enrolledIn(p: ProgramRef): Promise<number[]> {
  if (p.type === 'WORKSHOP') return (await prisma.registration.findMany({ where: { workshopId: p.id, status: 'ACTIVE' }, select: { memberId: true } })).map((r) => r.memberId);
  if (p.type === 'SCHOLARSHIP_CYCLE') return (await prisma.scholarshipParticipant.findMany({ where: { cycleId: p.id, status: 'ACTIVE' }, select: { memberId: true } })).map((r) => r.memberId);
  if (p.type === 'STUDY_SERIES') return (await prisma.studySeriesRegistration.findMany({ where: { seriesId: p.id, status: 'APPROVED' }, select: { memberId: true } })).map((r) => r.memberId);
  return (await prisma.mutualParticipant.findMany({ where: { cycleId: p.id, status: 'ACTIVE' }, select: { memberId: true } })).map((r) => r.memberId);
}

export const activeMembers = async () => (await prisma.member.findMany({ where: { status: { in: ['ACTIVE', 'REMOTE'] } }, select: { id: true } })).map((m) => m.id);
export const studyClubMembers = async () => (await prisma.studyClubMember.findMany({ where: { status: 'ACTIVE' }, select: { memberId: true } })).map((m) => m.memberId);

export interface ProgramOption { key: string; type: ProgramType; typeLabel: string; id: number; name: string; start: string | null; end: string | null }

/** כל התכניות לבחירה, עם תאריך התחלה וסיום (לסינון: מתחיל בקרוב, הסתיים, קורה עכשיו) */
export async function listPrograms(): Promise<ProgramOption[]> {
  const [workshops, sessionDates, cycles, cycleSessions, series, seriesSessions, mutual, mutualSessions] = await Promise.all([
    prisma.workshop.findMany({ select: { id: true, name: true }, orderBy: { id: 'desc' } }),
    prisma.workshopSession.groupBy({ by: ['workshopId'], _min: { date: true }, _max: { date: true } }),
    prisma.scholarshipCycle.findMany({ select: { id: true, name: true, year: true, startDate: true, endDate: true }, orderBy: { id: 'desc' } }),
    prisma.scholarshipSession.groupBy({ by: ['cycleId'], _min: { date: true }, _max: { date: true } }),
    prisma.studySeries.findMany({ select: { id: true, name: true, year: true, startDate: true, endDate: true }, orderBy: { id: 'desc' } }),
    prisma.studySeriesSession.groupBy({ by: ['seriesId'], _min: { date: true }, _max: { date: true } }),
    prisma.mutualCycle.findMany({ select: { id: true, name: true, year: true, startDate: true, endDate: true }, orderBy: { id: 'desc' } }),
    prisma.mutualSession.groupBy({ by: ['cycleId'], _min: { date: true }, _max: { date: true } }),
  ]);
  const wMap = new Map(sessionDates.map((s) => [s.workshopId, s]));
  const cMap = new Map(cycleSessions.map((s) => [s.cycleId, s]));
  const sMap = new Map(seriesSessions.map((s) => [s.seriesId, s]));
  const mMap = new Map(mutualSessions.map((s) => [s.cycleId, s]));
  const out: ProgramOption[] = [];
  for (const w of workshops) {
    const d = wMap.get(w.id);
    out.push({ key: `WORKSHOP:${w.id}`, type: 'WORKSHOP', typeLabel: PROGRAM_LABEL.WORKSHOP, id: w.id, name: w.name, start: d?._min.date ? toDateOnly(d._min.date) : null, end: d?._max.date ? toDateOnly(d._max.date) : null });
  }
  const dated = <T extends { id: number; name: string; year: number; startDate: string | null; endDate: string | null }>(type: ProgramType, rows: T[], map: Map<number, { _min: { date: string | null }; _max: { date: string | null } }>) => {
    for (const r of rows) {
      const d = map.get(r.id);
      out.push({ key: `${type}:${r.id}`, type, typeLabel: PROGRAM_LABEL[type], id: r.id, name: `${r.name} ${r.year}`, start: d?._min.date ?? r.startDate, end: d?._max.date ?? r.endDate });
    }
  };
  dated('SCHOLARSHIP_CYCLE', cycles, cMap);
  dated('STUDY_SERIES', series, sMap);
  dated('MUTUAL_CYCLE', mutual, mMap);
  return out;
}
