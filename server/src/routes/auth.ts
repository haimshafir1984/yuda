import { Request, Response, Router } from 'express';
import { z } from 'zod';
import * as accounts from '../auth/accountService';
import * as demoUsers from '../auth/demoUsers';
import { readAccessLog } from '../auth/accessLog';
import { authMode, cookieSecure, isReal, isTest } from '../auth/config';
import { currentUser } from '../auth/context';
import { rateLimit } from '../auth/hardening';
import { COOKIE_NAME, ROLE_COOKIE, SESSION_COOKIE, readCookie } from '../auth/middleware';
import { activeRole, rolesOf, withRoles } from '../auth/roles';
import { AREA_LABEL, MATRIX, ROLES, ROLE_LABEL, Role, permissionsOf } from '../auth/permissions';
import { listDemoUsers } from '../auth/users';
import { prisma } from '../db';
import { AppError } from '../errors';
import { asyncHandler, idParam } from '../http';

export const authRouter = Router();
export const loginLimiter = rateLimit('login', 20);

/** כשעוד לא נבחר תפקיד אין הרשאות, והלקוח מציג מסך בחירה */
const userView = (u: { id: number; name: string; role: Role; roles?: Role[]; rolePending?: boolean }) => ({
  user: {
    id: u.id, name: u.name, role: u.rolePending ? '' : u.role, roleLabel: u.rolePending ? '' : ROLE_LABEL[u.role],
    roles: (u.roles ?? [u.role]).map((role) => ({ role, label: ROLE_LABEL[role] })),
  },
  roleRequired: !!u.rolePending,
  permissions: u.rolePending ? null : permissionsOf(u.role),
  authDisabled: false,
  authMode: authMode(),
});

const me = () => {
  const u = currentUser();
  if (!u) return { user: null, permissions: null, authDisabled: !isReal() && process.env.AUTH_DISABLED === '1', authMode: authMode() };
  return { ...userView(u), authDisabled: !!u.synthetic };
};

const demoOnly = () => {
  if (isReal()) throw new AppError(404, 'NOT_FOUND', 'הנתיב לא נמצא');
};
/** הפעלה, סיסמאות וניהול משתמשים: במצב אמיתי בלבד */
const realOnly = () => {
  if (!isReal() || isTest()) throw new AppError(404, 'NOT_FOUND', 'הנתיב לא נמצא');
};

/** רשימת משתמשי ההדגמה למסך הכניסה (במצב הדגמה בלבד) */
authRouter.get('/demo-users', asyncHandler(async (_req, res) => {
  demoOnly();
  res.json(await listDemoUsers());
}));

authRouter.get('/me', (_req, res) => res.json(me()));

const sessionCookie = () => ({ httpOnly: true, secure: cookieSecure(), sameSite: 'strict' as const, path: '/' });

/** הדגמה: בוחרים משתמש. מצב אמיתי: מייל, סיסמה וקוד */
authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    if (isReal()) {
      const schema = isTest() ? accounts.testLoginSchema : accounts.loginSchema;
      const { token, user } = await accounts.login(schema.parse(req.body), { ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null });
      res.cookie(SESSION_COOKIE, token, sessionCookie()); // בלי תאריך תפוגה: נמחק בסגירת הדפדפן
      return res.json(userView(user));
    }
    const { userId } = z.object({ userId: z.number({ required_error: 'יש לבחור משתמש' }).int() }).parse(req.body);
    const user = await prisma.appUser.findUnique({ where: { id: userId }, include: withRoles });
    if (!user || !user.active || !user.systemAccess) throw new AppError(404, 'USER_NOT_FOUND', 'המשתמש לא נמצא');
    res.cookie(COOKIE_NAME, String(user.id), { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 24 * 3600 * 1000 });
    res.clearCookie(ROLE_COOKIE, { path: '/' });
    const roles = rolesOf(user);
    res.json(userView({ id: user.id, name: user.name, roles, ...activeRole(roles, null) }));
  }),
);

authRouter.post('/logout', asyncHandler(async (req, res) => {
  if (isReal()) {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await accounts.logout(token, currentUser());
    res.clearCookie(SESSION_COOKIE, sessionCookie());
  }
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.clearCookie(ROLE_COOKIE, { path: '/' });
  res.json({ ok: true });
}));

/** בחירת התפקיד הפעיל, או מעבר לתפקיד אחר. רק מהתפקידים של המשתמש עצמו */
authRouter.post('/role', asyncHandler(async (req, res) => {
  const user = currentUser();
  if (!user || user.synthetic) throw new AppError(401, 'UNAUTHENTICATED', 'יש להיכנס למערכת');
  const { role } = z.object({ role: z.string().max(40) }).parse(req.body);
  const chosen = user.roles?.find((r) => r === role);
  if (!chosen) throw new AppError(403, 'FORBIDDEN', 'התפקיד הזה לא שייך למשתמש שלך');
  if (isReal()) await accounts.selectSessionRole(user, chosen);
  else res.cookie(ROLE_COOKIE, `${user.id}:${chosen}`, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 24 * 3600 * 1000 });
  res.json(userView({ ...user, role: chosen, rolePending: false }));
}));

// ----- הפעלת חשבון מקישור אישי -----
const token = (req: Request) => String(req.params.token);
authRouter.get('/activate/:token', loginLimiter, asyncHandler(async (req, res) => { realOnly(); res.json(await accounts.activationInfo(token(req))); }));
authRouter.post('/activate/:token/password', loginLimiter, asyncHandler(async (req, res) => {
  realOnly();
  res.json(await accounts.activatePassword(token(req), z.object({ password: z.string().max(200) }).parse(req.body).password));
}));
authRouter.post('/activate/:token/confirm', loginLimiter, asyncHandler(async (req, res) => {
  realOnly();
  res.json(await accounts.activateConfirm(token(req), z.object({ code: z.string().trim().max(10) }).parse(req.body).code));
}));

authRouter.post('/password', loginLimiter, asyncHandler(async (req, res) => {
  realOnly();
  const u = currentUser();
  if (!u?.sessionId) throw new AppError(401, 'UNAUTHENTICATED', 'יש להיכנס למערכת');
  res.json(await accounts.changePassword(u.id, accounts.passwordChangeSchema.parse(req.body), u.sessionId));
}));

/** מטריצת ההרשאות לתצוגה במסך ההגדרות (אין בה מידע אישי) */
authRouter.get('/roles', (_req, res) =>
  res.json({
    areas: AREA_LABEL,
    roles: ROLES.filter((r) => !isReal() || r !== 'DEMO_ADMIN').map((r) => ({ role: r, label: ROLE_LABEL[r], permissions: MATRIX[r] })),
  }),
);

// ----- ניהול משתמשים ויומן גישה (אחרי אכיפת ההרשאות: ניהול באזור ההגדרות) -----
export const adminRouter = Router();
const actor = () => currentUser()!;
adminRouter.get('/users', asyncHandler(async (_req, res) => res.json(await accounts.listAccounts())));
adminRouter.post('/users', asyncHandler(async (req, res) => { realOnly(); res.status(201).json(await accounts.createAccount(accounts.createUserSchema.parse(req.body), actor())); }));
adminRouter.patch('/users/:id', asyncHandler(async (req, res) => { realOnly(); res.json(await accounts.updateAccount(idParam(req), accounts.updateUserSchema.parse(req.body), actor())); }));
// הדגמה ובדיקות: משתמשים בלי מייל וסיסמה. בשרת אמיתי הנתיבים האלה לא קיימים
adminRouter.post('/users/quick', asyncHandler(async (req, res) => { demoUsers.assertDemoMode(); res.status(201).json(await demoUsers.quickCreate(demoUsers.quickCreateSchema.parse(req.body))); }));
adminRouter.patch('/users/:id/quick', asyncHandler(async (req, res) => { demoUsers.assertDemoMode(); res.json(await demoUsers.quickUpdate(idParam(req), demoUsers.quickUpdateSchema.parse(req.body), actor())); }));
adminRouter.post('/users/:id/invite', asyncHandler(async (req, res) => { realOnly(); res.json(await accounts.reissueInvite(idParam(req), actor())); }));
adminRouter.get('/access-log', asyncHandler(async (req, res) => {
  const q = z.object({ userId: z.coerce.number().int().positive().optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), onlyDenied: z.enum(['true', 'false']).optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
  res.json(await readAccessLog({ ...q, onlyDenied: q.onlyDenied === 'true' }));
}));
