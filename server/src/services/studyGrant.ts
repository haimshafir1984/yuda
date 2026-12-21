/**
 * מלגה בסדרת צא ולמד, לפי הטבלה "קורסים צא ולמד" בקובץ שהאפיון מפנה אליו (תכנית מלגות, חישוב מלגה ביחס להשתתפות).
 * לוגיקה טהורה. מספר מפגשים שלא מופיע בטבלה (1, 2, 7, 8, 9 ומעל 10) מוחזר כ-null ולא מקבל סכום מומצא.
 */

/** מספר המפגשים בקורס -> (כמה מפגשים השתתף -> סכום). מי שלא מופיע מקבל 0 */
const COURSE_GRANT: Record<number, Record<number, number>> = {
  10: { 10: 1000, 9: 800, 8: 600 },
  6: { 6: 600, 5: 400, 4: 200 },
  5: { 5: 600, 4: 400, 3: 200 },
  4: { 4: 400, 3: 200 },
  3: { 3: 400, 2: 200 },
};

/** הטבלה לתצוגה בלבד: מספר מפגשים -> שורות (כמה מפגשים השתתף -> מלגה) */
export const grantTable = () => Object.entries(COURSE_GRANT).map(([sessions, rows]) => ({ sessions: Number(sessions), rows: Object.entries(rows).map(([attended, grant]) => ({ attended: Number(attended), grant })) })).sort((a, b) => a.sessions - b.sessions);

export function studyGrant(total: number | null, attended: number): number | null {
  if (!total) return null;
  const row = COURSE_GRANT[total];
  return row ? row[Math.min(attended, total)] ?? 0 : null;
}

/** המלגה המרבית של הסדרה: מי שהשתתף בכל המפגשים. מתמלאת אוטומטית, לא מוזנת ידנית */
export const maxGrant = (total: number | null) => studyGrant(total, total ?? 0);

/** כמה מפגשים יש בקורס: בסדרה שהסתיימה, המפגשים שהתקיימו בפועל. לפני כן, המתוכנן */
export function courseTotal(s: { status: string; sessionsCount: number | null; sessions: { held: boolean | null }[] }): number | null {
  if (s.status === 'FINISHED') return s.sessions.filter((x) => x.held === true).length || null;
  return s.sessions.length || s.sessionsCount;
}
