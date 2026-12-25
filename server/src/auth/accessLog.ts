/**
 * יומן גישה (תקנה 10): מי, מתי, לאיזה נתיב, והאם הותר. נרשם במצב אמיתי.
 * אין בקוד פעולה שמוחקת או משנה רשומות. לפי התקנות שומרים לפחות 24 חודשים.
 * לא נשמרים תוכן בקשות, פרמטרים בכתובת או טוקנים.
 */
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../db';
import { isReal } from './config';
import { AuthUser, currentUser } from './context';

const pending = new Set<Promise<unknown>>();
/** לבדיקות: מחכה לרשומות שנכתבות ברקע */
export const flushAccessLog = () => Promise.all([...pending]);

type Row = { userId?: number | null; userName?: string | null; role?: string | null; method?: string | null; path?: string | null; status?: number | null; ip?: string | null; event?: string | null; detail?: string | null };

function write(data: Row) {
  const p = prisma.accessLog.create({ data }).catch(() => { console.error('Access log write failed'); });
  pending.add(p);
  void p.finally(() => pending.delete(p));
  return p;
}

export async function logEvent(event: string, user: AuthUser | null, detail?: string, ip?: string | null) {
  if (!isReal()) return;
  await write({ event, userId: user?.id ?? null, userName: user?.name ?? null, role: user?.role ?? null, detail: detail ?? null, ip: ip ?? null });
}

/** קישורים אישיים הם סוד: מוסתרים ביומן */
export const redactPath = (path: string) =>
  path.split('?')[0]
    .replace(/(\/public\/(?:invitations|questionnaires|forms|rsvp|therapist-report|treatment-feedback|treatment-copay|study-attendance|attendance)\/)[^/]+/, '$1:token')
    .replace(/(\/webhooks\/nedarim\/)[^/]+/, '$1:ref')
    .replace(/(\/auth\/activate\/)[^/]+/, '$1:token');

export function accessLogger(req: Request, res: Response, next: NextFunction) {
  if (!isReal() || req.path === '/health' || req.path === '/auth/me') return next();
  const path = redactPath(req.originalUrl);
  const ip = req.ip ?? null;
  const method = req.method;
  let user: AuthUser | null = null;
  // המשתמש נקרא כשהבקשה עוד בהקשר שלו
  res.locals.captureUser = () => { user = currentUser(); };
  res.on('finish', () => void write({ userId: user?.id ?? null, userName: user?.name ?? null, role: user?.role ?? null, method, path, status: res.statusCode, ip }));
  next();
}

export async function readAccessLog(filter: { userId?: number; from?: string; to?: string; onlyDenied?: boolean; page: number }) {
  const size = 100;
  const where = {
    userId: filter.userId,
    at: { ...(filter.from ? { gte: new Date(`${filter.from}T00:00:00`) } : {}), ...(filter.to ? { lte: new Date(`${filter.to}T23:59:59.999`) } : {}) },
    ...(filter.onlyDenied ? { OR: [{ status: { in: [401, 403, 429] } }, { event: 'LOGIN_FAILED' }] } : {}),
  };
  const [total, rows] = await Promise.all([prisma.accessLog.count({ where }), prisma.accessLog.findMany({ where, orderBy: { id: 'desc' }, skip: (filter.page - 1) * size, take: size })]);
  return { total, pageSize: size, page: filter.page, items: rows.map((r) => ({ ...r, at: r.at.toISOString() })) };
}
