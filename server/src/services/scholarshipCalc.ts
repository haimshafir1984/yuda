/**
 * חישוב הזכאות למלגה בתכנית המלגות לסטודנטים, לפי הטבלה בקובץ שהאפיון מפנה אליו.
 * לוגיקה טהורה, בלי מסד. צירוף שלא מופיע בטבלה מוחזר כ-null ולא מקבל סכום מומצא.
 */
export type Participation = 'FULL' | 'WINTER' | 'SUMMER';

/** מפגשי לימוד שהתקיימו בחודש -> (כמה השתתף -> סכום). מי שלא מופיע מקבל 0 */
const STUDY_ONLY: Record<number, Record<number, number>> = {
  5: { 5: 600, 4: 400, 3: 200 },
  4: { 4: 600, 3: 400 },
  3: { 3: 600, 2: 400 },
  2: { 2: 400 },
  1: { 1: 200 },
};

export function monthlyAmount(c: { study: number; studyAttended: number; bonding: number; bondingAttended: number }): number | null {
  if (c.bonding === 0) {
    if (c.study === 0) return 0;
    const row = STUDY_ONLY[c.study];
    return row ? row[c.studyAttended] ?? 0 : null;
  }
  if (c.bonding !== 1) return null;
  if (c.study === 0) return c.bondingAttended ? 600 : 0;
  if (c.study !== 1) return null;
  if (!c.bondingAttended) return 0;
  return c.studyAttended ? 600 : 400;
}

export interface CalcSession { id: number; date: string; kind: 'STUDY' | 'BONDING'; held: boolean | null }
export interface CalcInput {
  participation: Participation;
  leftAt: string | null;
  today: string;
  finished: boolean;
  sessions: CalcSession[];
  attended: Set<number>;
  taskBonuses: { name: string; amount: number }[];
  bonus: { minPercent: number; amount: number } | null;
}
/** FINAL: חושב. OPEN: החודש לא הסתיים. UNMARKED: יש מפגש בלי נוכחות. NO_RULE: אין שורה מתאימה בטבלה */
export type MonthState = 'FINAL' | 'OPEN' | 'UNMARKED' | 'NO_RULE';

const WINTER_MONTHS = [10, 11, 12, 1, 2, 3];
const inParticipation = (p: Participation, month: string) => p === 'FULL' || WINTER_MONTHS.includes(Number(month.slice(5, 7))) === (p === 'WINTER');

export function eligibility(input: CalcInput) {
  const monthOf = (date: string) => date.slice(0, 7);
  const mine = input.sessions.filter((s) => inParticipation(input.participation, monthOf(s.date)) && (!input.leftAt || monthOf(s.date) <= monthOf(input.leftAt)));
  const months = [...new Set(mine.map((s) => monthOf(s.date)))].sort().map((month) => {
    const inMonth = mine.filter((s) => monthOf(s.date) === month);
    const held = inMonth.filter((s) => s.held === true);
    const count = (kind: CalcSession['kind']) => held.filter((s) => s.kind === kind);
    const study = count('STUDY');
    const bonding = count('BONDING');
    const went = (list: CalcSession[]) => list.filter((s) => input.attended.has(s.id)).length;
    const ended = month < monthOf(input.today);
    let state: MonthState = !ended ? 'OPEN' : inMonth.some((s) => s.held === null) ? 'UNMARKED' : 'FINAL';
    const amount = state === 'FINAL' ? monthlyAmount({ study: study.length, studyAttended: went(study), bonding: bonding.length, bondingAttended: went(bonding) }) : null;
    if (state === 'FINAL' && amount === null) state = 'NO_RULE';
    return { month, held: held.length, attended: went(held), amount, state };
  });

  const held = months.reduce((n, m) => n + m.held, 0);
  const attended = months.reduce((n, m) => n + m.attended, 0);
  const percent = held ? Math.round((attended / held) * 100) : 0;
  const specialBonus = input.finished && input.bonus && held > 0 && percent >= input.bonus.minPercent ? input.bonus.amount : 0;
  const total = months.reduce((n, m) => n + (m.amount ?? 0), 0) + input.taskBonuses.reduce((n, t) => n + t.amount, 0) + specialBonus;
  return { months, held, attended, percent, taskBonuses: input.taskBonuses, specialBonus, total };
}
