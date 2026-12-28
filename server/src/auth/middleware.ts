import { NextFunction, Request, Response } from 'express';
import { prisma } from '../db';
import { AppError } from '../errors';
import { resolveSession } from './accountService';
import { isReal } from './config';
import { AuthUser, currentUser, runWithUser } from './context';
import { AREA_LABEL, LEVEL, MATRIX, REQUEST_SCOPE, areaOfPath, isCanonicalPath, requiredLevel } from './permissions';
import { activeRole, rolesOf, withRoles } from './roles';

export const COOKIE_NAME = 'crm_user';
export const SESSION_COOKIE = 'crm_session';
/** הדגמה: התפקיד שנבחר, בצורה "מזהה משתמש:תפקיד", כדי שלא יעבור למשתמש אחר */
export const ROLE_COOKIE = 'crm_role';

export const readCookie = (req: Request, name: string): string | undefined => {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
};

const authDisabled = () => process.env.AUTH_DISABLED === '1';

/** במצב הדגמה: cookie עם מזהה משתמש (או הכותרת x-demo-user, לבדיקות וכלים) */
async function demoUser(req: Request): Promise<AuthUser | null> {
  const raw = (req.headers['x-demo-user'] as string | undefined) ?? readCookie(req, COOKIE_NAME);
  const id = raw ? Number(raw) : NaN;
  if (Number.isInteger(id) && id > 0) {
    const row = await prisma.appUser.findUnique({ where: { id }, include: withRoles });
    const roles = row?.active && row.systemAccess ? rolesOf(row) : [];
    if (row && roles.length) {
      const [owner, picked] = (readCookie(req, ROLE_COOKIE) ?? '').split(':');
      const chosen = (req.headers['x-demo-role'] as string | undefined) ?? (owner === String(row.id) ? picked : undefined);
      return { id: row.id, name: row.name, roles, ...activeRole(roles, chosen) };
    }
  }
  return authDisabled() ? { id: 0, name: '', role: 'DEMO_ADMIN', synthetic: true } : null;
}

/** במצב אמיתי: סשן בלבד. עוגיית ההדגמה, הכותרת x-demo-user ו-AUTH_DISABLED לא משפיעים */
async function sessionUser(req: Request): Promise<AuthUser | null> {
  const token = readCookie(req, SESSION_COOKIE);
  return token ? resolveSession(token) : null;
}

export async function attachUser(req: Request, res: Response, next: NextFunction) {
  try {
    const user = isReal() ? await sessionUser(req) : await demoUser(req);
    runWithUser(user, () => {
      res.locals.captureUser?.();
      next();
    });
  } catch (e) {
    next(e);
  }
}

// ---------- היקף: פניות לפי קטגוריה (אחות ומגשר), ופעילויות לפי רכז ----------

const requestType = async (path: string) => {
  const m = /^\/service-requests\/(\d+)/.exec(path);
  return m ? (await prisma.serviceRequest.findUnique({ where: { id: Number(m[1]) } }))?.type : undefined;
};

/** מזהה הפעילות שאליה שייך הנתיב (לרכז של סדנה / אירוע ספציפי) */
async function workshopOfPath(path: string): Promise<number | null> {
  let m = /^\/workshops\/(\d+)/.exec(path);
  if (m) return Number(m[1]);
  m = /^\/sessions\/(\d+)/.exec(path);
  if (m) return (await prisma.workshopSession.findUnique({ where: { id: Number(m[1]) } }))?.workshopId ?? null;
  m = /^\/registrations\/(\d+)/.exec(path);
  if (m) return (await prisma.registration.findUnique({ where: { id: Number(m[1]) } }))?.workshopId ?? null;
  m = /^\/questions\/(\d+)/.exec(path);
  if (m) return (await prisma.workshopQuestion.findUnique({ where: { id: Number(m[1]) } }))?.workshopId ?? null;
  return null;
}

/**
 * אכיפת הרשאות על כל נתיבי ה-API (חוץ מכניסה, דף החבר והרישום הציבורי):
 * 1. חייב משתמש מזוהה. 2. רמת ההרשאה של התפקיד באזור (צפייה, עריכה, ניהול).
 * 3. אחות ומגשר: רק פניות מהקטגוריה שלהם. 4. רכז פעילות ספציפית: רק הפעילויות שלו.
 */
export async function requireAccess(req: Request, _res: Response, next: NextFunction) {
  try {
    const user = currentUser();
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'יש להיכנס למערכת');
    if (user.rolePending) throw new AppError(403, 'ROLE_REQUIRED', 'יש לבחור באיזה תפקיד עובדים');

    const area = isCanonicalPath(req.path) ? areaOfPath(req.path) : null;
    if (area === null) throw new AppError(404, 'NOT_FOUND', 'הנתיב לא נמצא');
    if (area === 'staff') return next();
    if (area === 'familyFinance') {
      const { family, finance } = MATRIX[user.role];
      if (req.method !== 'GET' || Math.max(family, finance) < LEVEL.VIEW) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לצפות בכספי קשר משפחתי');
      return next();
    }

    const level = MATRIX[user.role][area];
    const needed = requiredLevel(req.method, req.path);
    if (level < needed)
      throw new AppError(403, 'FORBIDDEN', needed === LEVEL.VIEW ? `אין לך הרשאה לצפות באזור "${AREA_LABEL[area]}"` : `אין לך הרשאה לבצע שינויים באזור "${AREA_LABEL[area]}" (נדרשת הרשאת ${needed === LEVEL.MANAGE ? 'ניהול' : 'עריכה'})`);

    // גישור משפחתי: לא לאחות (המגשר, העו"סיות והמנהלים בלבד)
    if (user.role === 'NURSE' && /^\/(mediations(\/|$)|external-parent-meetings(\/|$)|members\/\d+\/mediations$)/.test(req.path))
      throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לאזור הגישור המשפחתי');

    // אחות ומגשר: גישה לפניות מהקטגוריה שלהם בלבד
    const scope = REQUEST_SCOPE[user.role];
    if (area === 'requests' && scope) {
      if (req.method === 'POST' && req.path === '/service-requests') {
        if (req.body?.type !== scope) throw new AppError(403, 'FORBIDDEN', 'אפשר לפתוח רק פניות מהקטגוריה שלך');
      } else {
        const type = await requestType(req.path);
        // נתיב של פנייה מסוימת שלא נמצאה נחסם, ולא עובר
        if (/^\/service-requests\/\d+/.test(req.path) && !type) throw new AppError(404, 'NOT_FOUND', 'הפנייה לא נמצאה');
        if (type && type !== scope) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לפנייה מקטגוריה זו');
      }
    }

    // רכז של סדנה / אירוע ספציפי: רק הפעילויות שלו, ומתוך החברים רק שם וטלפון
    if (user.role === 'PROGRAM_COORDINATOR') {
      if (area === 'workshops') {
        if (/^\/(soon|proposals)(\/|$)/.test(req.path)) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לאזור זה');
        // שיוך רכז לפעילות נקבע על ידי מי שמנהל את האירועים, לא על ידי הרכז עצמו
        if (req.method !== 'GET' && req.body?.coordinatorId !== undefined && req.body.coordinatorId !== user.id)
          throw new AppError(403, 'FORBIDDEN', 'אי אפשר לשנות את שיוך הרכז');
        const workshopId = await workshopOfPath(req.path);
        if (workshopId !== null) {
          const w = await prisma.workshop.findUnique({ where: { id: workshopId }, select: { coordinatorId: true } });
          if (!w || w.coordinatorId !== user.id) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לפעילות זו');
        } else if (req.method !== 'GET' || /^\/(workshops|sessions|questions|registrations)\/\d+/.test(req.path)) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לפעולה זו');
      }
      if (area === 'members' && !(req.method === 'GET' && /^\/members(\/\d+)?$/.test(req.path)))
        throw new AppError(403, 'FORBIDDEN', 'אפשר לצפות רק בשם ובטלפון של החברים');
    }
    // העו"סית רואה ופועלת גם על רשומות של עו"סית אחרת (לפי האפיון)
    next();
  } catch (e) {
    next(e);
  }
}
