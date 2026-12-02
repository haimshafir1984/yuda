/**
 * מנרמל מספר טלפון לספרות בלבד, עם קידומת 972 מומרת ל-0.
 * גיליונות אלקטרוניים מוחקים את ה-0 מתחילת המספר, ולכן משלימים אותו: נייד של 9 ספרות שמתחיל ב-5,
 * וקווי של 8 ספרות שמתחיל ב-2, 3, 4, 8 או 9. מספר אחר לא משתנה.
 */
export const normalizePhone = (raw: string): string => {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('972')) digits = `0${digits.slice(3)}`;
  else if (digits.length === 9 && digits[0] === '5') digits = `0${digits}`;
  else if (digits.length === 8 && /[23489]/.test(digits[0])) digits = `0${digits}`;
  return digits;
};
