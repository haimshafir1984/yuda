/** הקשחת HTTP: כותרות אבטחה, בדיקת מקור לבקשות שמשנות נתונים, והגבלת קצב */
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors';
import { cookieSecure, isReal } from './config';

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // קישורים אישיים מכילים טוקן: הכתובת לא נשלחת לאתרים אחרים
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-src https://www.matara.pro https://matara.pro; frame-ancestors 'none'",
  });
  if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
  if (isReal() && cookieSecure()) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

const hostOf = (url: string) => {
  try { return new URL(url).host; } catch { return null; }
};

/** נוסף על SameSite=Strict: בקשה שמשנה נתונים חייבת להגיע מהאתר עצמו */
export function sameOrigin(req: Request, _res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!isReal() || !origin || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const host = hostOf(origin);
  if (host && (host === req.headers.host || host === hostOf(process.env.PUBLIC_BASE_URL ?? ''))) return next();
  next(new AppError(403, 'BAD_ORIGIN', 'הבקשה הגיעה ממקור לא מורשה'));
}

/** מונה בזיכרון, מתאים לשרת יחיד. בכמה שרתים צריך הגבלה בשכבת הרשת */
export function rateLimit(name: string, perMinute: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  const limiter = (req: Request, res: Response, next: NextFunction) => {
    if (!isReal()) return next();
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    const key = `${name}:${req.ip}`;
    const entry = hits.get(key);
    if (!entry || entry.reset <= now) hits.set(key, { count: 1, reset: now + 60_000 });
    else if (++entry.count > perMinute) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return next(new AppError(429, 'RATE_LIMITED', 'יותר מדי בקשות. נסו שוב בעוד דקה'));
    }
    next();
  };
  limiter.reset = () => hits.clear();
  return limiter;
}
