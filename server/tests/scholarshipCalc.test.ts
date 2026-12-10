import { describe, expect, it } from 'vitest';
import { eligibility, monthlyAmount, CalcSession } from '../src/services/scholarshipCalc';

/** הטבלה מקובץ "תכנית מלגות - חישוב מלגה ביחס להשתתפות" שהאפיון מפנה אליו */
const study = (held: number, attended: number) => monthlyAmount({ study: held, studyAttended: attended, bonding: 0, bondingAttended: 0 });

describe('מלגה חודשית לפי הטבלה', () => {
  it.each([
    [5, 5, 600], [5, 4, 400], [5, 3, 200], [5, 2, 0], [5, 1, 0],
    [4, 4, 600], [4, 3, 400], [4, 2, 0], [4, 1, 0],
    [3, 3, 600], [3, 2, 400], [3, 1, 0],
    [2, 2, 400], [2, 1, 0],
    [1, 1, 200], [1, 0, 0],
  ])('%i מפגשי לימוד, השתתף ב-%i: %i ש"ח', (held, attended, amount) => {
    expect(study(held, attended)).toBe(amount);
  });

  it.each([
    [1, 1, 600], // בשניהם
    [1, 0, 0], // רק במפגש הלימוד
    [0, 1, 400], // רק ביום הגיבוש
    [0, 0, 0],
  ])('מפגש לימוד אחד ויום גיבוש (לימוד %i, גיבוש %i): %i', (s, b, amount) => {
    expect(monthlyAmount({ study: 1, studyAttended: s, bonding: 1, bondingAttended: b })).toBe(amount);
  });

  it('חודש שיש בו רק יום גיבוש: 600 למי שהשתתף', () => {
    expect(monthlyAmount({ study: 0, studyAttended: 0, bonding: 1, bondingAttended: 1 })).toBe(600);
    expect(monthlyAmount({ study: 0, studyAttended: 0, bonding: 1, bondingAttended: 0 })).toBe(0);
  });

  it('צירוף שלא מופיע בטבלה לא מקבל סכום מומצא', () => {
    expect(study(6, 6)).toBeNull();
    expect(monthlyAmount({ study: 3, studyAttended: 3, bonding: 1, bondingAttended: 1 })).toBeNull();
    expect(monthlyAmount({ study: 0, studyAttended: 0, bonding: 2, bondingAttended: 2 })).toBeNull();
  });
});

let id = 0;
const s = (date: string, held: boolean | null = true, kind: 'STUDY' | 'BONDING' = 'STUDY'): CalcSession => ({ id: (id += 1), date, kind, held });
const month = (m: string, count: number) => Array.from({ length: count }, (_, i) => s(`${m}-${String(i * 7 + 1).padStart(2, '0')}`));
const base = { participation: 'FULL' as const, leftAt: null, today: '2030-01-01', finished: false, taskBonuses: [], bonus: null };

describe('זכאות מצטברת של משתתף', () => {
  it('הסימולציה של מחזור 2027 מהקובץ: 6,400 למי שהגיע לכל המפגשים', () => {
    const sessions = [
      ...['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'].flatMap((m) => month(m, 4)),
      s('2027-04-05'), s('2027-04-20', true, 'BONDING'),
      ...['2027-05', '2027-06', '2027-07'].flatMap((m) => month(m, 3)),
      ...month('2027-08', 2),
    ];
    const r = eligibility({ ...base, sessions, attended: new Set(sessions.map((x) => x.id)) });
    expect(r.total).toBe(6400);
    expect(r.percent).toBe(100);
  });

  it('חודש שעוד לא הסתיים לא מציג סכום', () => {
    const sessions = month('2026-11', 3);
    const r = eligibility({ ...base, today: '2026-11-20', sessions, attended: new Set(sessions.map((x) => x.id)) });
    expect(r.months[0]).toMatchObject({ month: '2026-11', held: 3, attended: 3, amount: null, state: 'OPEN' });
    expect(r.total).toBe(0);
  });

  it('מפגש שעבר ולא סומנה בו נוכחות עוצר את חישוב החודש', () => {
    const sessions = [...month('2026-10', 3), s('2026-10-29', null)];
    const r = eligibility({ ...base, sessions, attended: new Set(sessions.map((x) => x.id)) });
    expect(r.months[0]).toMatchObject({ amount: null, state: 'UNMARKED' });
  });

  it('מפגש שסומן שלא התקיים לא נספר', () => {
    const sessions = [...month('2026-10', 3), s('2026-10-29', false)];
    const r = eligibility({ ...base, sessions, attended: new Set(sessions.map((x) => x.id)) });
    expect(r.months[0]).toMatchObject({ held: 3, attended: 3, amount: 600, state: 'FINAL' });
  });

  it('משתתף חצי שנה נספר רק בחודשים שלו', () => {
    const sessions = [...month('2026-10', 3), ...month('2027-04', 3)];
    const attended = new Set(sessions.map((x) => x.id));
    expect(eligibility({ ...base, participation: 'WINTER', sessions, attended }).months.map((m) => m.month)).toEqual(['2026-10']);
    expect(eligibility({ ...base, participation: 'SUMMER', sessions, attended }).months.map((m) => m.month)).toEqual(['2027-04']);
  });

  it('מי שיצא מהמחזור לא נספר בחודשים שאחרי היציאה', () => {
    const sessions = [...month('2026-10', 3), ...month('2026-11', 3)];
    const r = eligibility({ ...base, leftAt: '2026-10-25', sessions, attended: new Set(sessions.map((x) => x.id)) });
    expect(r.months.map((m) => m.month)).toEqual(['2026-10']);
  });

  it('בונוס משימות מתווסף, ובונוס מיוחד רק בסוף המחזור ומעל האחוז שנקבע', () => {
    const sessions = month('2026-10', 4);
    const three = new Set(sessions.slice(0, 3).map((x) => x.id));
    const input = { ...base, sessions, attended: three, taskBonuses: [{ name: 'עבודה', amount: 100 }], bonus: { minPercent: 75, amount: 600 } };
    expect(eligibility(input)).toMatchObject({ percent: 75, specialBonus: 0, total: 500 });
    expect(eligibility({ ...input, finished: true })).toMatchObject({ specialBonus: 600, total: 1100 });
    expect(eligibility({ ...input, finished: true, bonus: { minPercent: 90, amount: 600 } })).toMatchObject({ specialBonus: 0, total: 500 });
  });
});
