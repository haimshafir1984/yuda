import { normalizePhone } from '../lib/phone';

/**
 * מצב הכניסה, מוגדר בסביבה בלבד:
 * demo (ברירת מחדל) - בחירת משתמש בלי סיסמה, להצגה עם נתונים בדויים.
 * test - לשלב ההדגמה: רק המיילים ב-LOGIN_EMAILS, עם הסיסמה LOGIN_PASSWORD, וכל תפקיד לבחירה.
 * real - מייל, סיסמה וקוד מאפליקציית אימות.
 * ב-test וב-real אין שום דרך להזדהות בלי סשן.
 */
export type AuthMode = 'demo' | 'test' | 'real';

export const authMode = (): AuthMode => (process.env.AUTH_MODE === 'real' || process.env.AUTH_MODE === 'test' ? process.env.AUTH_MODE : 'demo');
/** נדרשת כניסה (test ו-real) */
export const isReal = () => authMode() !== 'demo';
export const isTest = () => authMode() === 'test';
/** מצב בדיקות: מי רשאי להיכנס */
export const loginEmails = (env: NodeJS.ProcessEnv = process.env) => (env.LOGIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** מצב בדיקות: הטלפונים שהדף האישי של החבר פתוח להם. ריק = הדף סגור */
export const memberPhones = (env: NodeJS.ProcessEnv = process.env) => (env.MEMBER_PHONES ?? '').split(',').map(normalizePhone).filter(Boolean);

const positive = (v: string | undefined, fallback: number) => (Number(v) > 0 ? Number(v) : fallback);
export const sessionIdleMs = () => positive(process.env.SESSION_IDLE_MINUTES, 30) * 60_000;
export const sessionMaxMs = () => positive(process.env.SESSION_MAX_HOURS, 12) * 3_600_000;
/** COOKIE_SECURE=0 מיועד רק לבדיקה מקומית בלי HTTPS */
export const cookieSecure = () => process.env.COOKIE_SECURE !== '0';

/** נבדק בעלייה. עדיף לא לעלות מאשר לעלות בהגדרה לא בטוחה */
export function configErrors(env: NodeJS.ProcessEnv = process.env): string[] {
  const errors: string[] = [];
  if (env.AUTH_MODE && !['demo', 'test', 'real'].includes(env.AUTH_MODE)) errors.push('AUTH_MODE חייב להיות demo, test או real');
  if (env.AUTH_MODE !== 'real' && env.AUTH_MODE !== 'test') return errors;
  if (env.AUTH_MODE === 'test' && (!loginEmails(env).length || !env.LOGIN_PASSWORD)) errors.push('במצב בדיקות חובה להגדיר LOGIN_EMAILS ו-LOGIN_PASSWORD');
  if (env.AUTH_MODE === 'real' && (env.APP_SECRET ?? '').length < 32) errors.push('במצב אמיתי חובה להגדיר APP_SECRET באורך 32 תווים לפחות');
  if (env.AUTH_DISABLED === '1') errors.push('במצב אמיתי אסור להגדיר AUTH_DISABLED=1');
  const base = env.PUBLIC_BASE_URL ?? '';
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(base);
  if (!base.startsWith('https://') && !local) errors.push('במצב אמיתי PUBLIC_BASE_URL חייב להיות כתובת https');
  if (env.COOKIE_SECURE === '0' && !local) errors.push('COOKIE_SECURE=0 מותר רק בבדיקה מקומית');
  return errors;
}
