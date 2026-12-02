/**
 * גישה לממשק של אתר העמותה. השרת של האתר שולח מפתח סודי; הדפדפן של הגולש לא פונה לכאן.
 * המפתח (SITE_API_KEY) פותח רק את /api/site, ולא נותן גישה לנתיבי הצוות.
 * בלי מפתח: בהדגמה הממשק פתוח (נתונים בדויים), ובשרת אמיתי הוא סגור.
 */
import { createHash, timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors';
import { isReal } from './config';

export const MIN_KEY_LENGTH = 32;
const digest = (v: string) => createHash('sha256').update(v).digest();

const givenKey = (req: Request) => {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  return bearer ?? String(req.headers['x-api-key'] ?? '');
};

export function siteAccess(req: Request, _res: Response, next: NextFunction) {
  const key = process.env.SITE_API_KEY ?? '';
  if (!key && !isReal()) return next();
  if (key.length < MIN_KEY_LENGTH) return next(new AppError(503, 'SITE_API_DISABLED', 'הממשק לאתר לא הופעל בשרת'));
  if (!timingSafeEqual(digest(givenKey(req)), digest(key))) return next(new AppError(401, 'BAD_API_KEY', 'מפתח הגישה חסר או שגוי'));
  next();
}
