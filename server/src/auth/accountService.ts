/** חשבונות אמיתיים: הזמנה, הפעלה, כניסה, סשנים וניהול משתמשים */
import { AppUser } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { isTest, loginEmails, sessionIdleMs, sessionMaxMs } from './config';
import { decrypt, encrypt, hashPassword, matchTotp, newTotpSecret, otpauthUri, randomToken, sha256, verifyPassword } from './crypto';
import { logEvent } from './accessLog';
import { AuthUser } from './context';
import { activeRole, hasAnyRole, roleLabels, rolesOf, withRoles } from './roles';
import { ROLES, ROLE_LABEL, Role, isRole } from './permissions';

export const MIN_PASSWORD = 12;
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
const INVITE_HOURS = 48;
const RECOVERY_CODES = 8;
/** תפקידים שאפשר לתת במצב אמיתי: בלי תפקיד ההדגמה */
export const REAL_ROLES = ROLES.filter((r) => r !== 'DEMO_ADMIN');
const ADMIN_ROLE: Role = 'GENERAL_MANAGER';

const COMMON = ['password', '123456', '12345678', 'qwerty', 'abc123', 'admin', 'welcome', 'letmein', 'iloveyou', 'yuda', 'hatzer'];

export function passwordProblem(password: string, user: { email: string | null; name: string }): string | null {
  if (password.length < MIN_PASSWORD) return `הסיסמה צריכה להכיל לפחות ${MIN_PASSWORD} תווים`;
  if (password.length > 200) return 'הסיסמה ארוכה מדי';
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5) return 'הסיסמה חוזרת על אותם תווים';
  // סיסמה שבלי המילים הנפוצות, המספרים והסימנים לא נשאר ממנה כמעט כלום
  const rest = COMMON.reduce((text, word) => text.split(word).join(''), lower).replace(/[\p{N}\p{P}\p{S}\s]/gu, '');
  if (COMMON.some((c) => lower.includes(c)) && rest.length < 4) return 'הסיסמה נפוצה מדי';
  const local = user.email?.split('@')[0].toLowerCase();
  if ((local && local.length >= 4 && lower.includes(local)) || lower.includes(user.name.toLowerCase())) return 'הסיסמה לא יכולה להכיל את השם או את המייל';
  return null;
}

const base = () => (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
const invite = () => {
  const token = randomToken();
  return { token, data: { inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + INVITE_HOURS * 3_600_000) } };
};
const activationLink = (token: string) => `${base()}/activate/${token}`;

type Account = AppUser & { extraRoles: { role: string }[] };

/** אילו תפקידים אפשר לבחור אחרי הכניסה. במצב בדיקות: כולם, כולל "הדגמה: רואה הכל" */
const sessionRoles = (u: Account): Role[] => (isTest() ? ['DEMO_ADMIN', ...REAL_ROLES] : rolesOf(u).filter((r) => r !== 'DEMO_ADMIN'));
/** מצב בדיקות: הרשימה בסביבה היא שקובעת, גם לסשן פתוח */
const canSignIn = (u: AppUser) => (isTest() ? !!u.email && loginEmails().includes(u.email) : !!u.totpEnabledAt);

export const accountDto = (u: Account) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  roles: rolesOf(u),
  roleLabel: roleLabels(rolesOf(u)),
  active: u.active,
  status: !u.active ? 'DISABLED' : u.totpEnabledAt ? 'READY' : 'PENDING',
  locked: !!u.lockedUntil && u.lockedUntil > new Date(),
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
});

// ---------- ניהול משתמשים ----------

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'יש להזין שם').max(80),
  email: z.string().trim().toLowerCase().email('כתובת מייל לא תקינה').max(200),
  phone: z.string().trim().max(30).nullish().transform((v) => v || null),
  role: z.enum(REAL_ROLES as [Role, ...Role[]], { errorMap: () => ({ message: 'יש לבחור תפקיד' }) }),
  /** תפקידים נוספים של אותו אדם */
  extraRoles: z.array(z.enum(REAL_ROLES as [Role, ...Role[]])).max(REAL_ROLES.length).default([]),
});
export const updateUserSchema = z.object({
  role: z.enum(REAL_ROLES as [Role, ...Role[]]).optional(),
  extraRoles: z.array(z.enum(REAL_ROLES as [Role, ...Role[]])).max(REAL_ROLES.length).optional(),
  active: z.boolean().optional(),
});

/** בלי כפילות, ובלי התפקיד הראשי */
const extrasOf = (role: string, list: Role[]) => [...new Set(list)].filter((r) => r !== role).map((r) => ({ role: r }));

export const listAccounts = async () => (await prisma.appUser.findMany({ where: { role: { not: 'DEMO_ADMIN' }, systemAccess: true }, include: withRoles, orderBy: { id: 'asc' } })).map(accountDto);

export async function createAccount(input: z.infer<typeof createUserSchema>, by: AuthUser | null) {
  // השם משמש לשיוך רשומות, ולכן חייב להיות ייחודי ולא משתנה
  if (await prisma.appUser.findFirst({ where: { OR: [{ name: input.name }, { email: input.email }] } }))
    throw new AppError(409, 'USER_EXISTS', 'כבר קיים משתמש עם השם או המייל האלה');
  const { token, data } = invite();
  const { extraRoles, ...fields } = input;
  const user = await prisma.appUser.create({ data: { ...fields, ...data, extraRoles: { create: extrasOf(input.role, extraRoles) } }, include: withRoles });
  await logEvent('USER_CREATED', by, `${user.name} (${rolesOf(user).join(', ')})`);
  return { user: accountDto(user), activationLink: activationLink(token) };
}

async function managed(id: number) {
  const user = await prisma.appUser.findUnique({ where: { id }, include: withRoles });
  if (!user || user.role === 'DEMO_ADMIN' || !user.systemAccess) throw notFound('המשתמש');
  return user;
}

const revokeSessions = (userId: number, exceptId?: string) =>
  prisma.session.updateMany({ where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { revokedAt: new Date() } });

/** תמיד נשאר לפחות מנהל אחד שיכול להיכנס */
async function assertNotLastAdmin(user: Account) {
  if (!rolesOf(user).includes(ADMIN_ROLE) || !user.active) return;
  const others = await prisma.appUser.count({ where: { ...hasAnyRole([ADMIN_ROLE]), active: true, id: { not: user.id }, totpEnabledAt: { not: null } } });
  if (!others) throw new AppError(409, 'LAST_ADMIN', 'זה המנהל הפעיל היחיד, ולכן אי אפשר להשבית אותו או לשנות את תפקידו');
}

export async function updateAccount(id: number, input: z.infer<typeof updateUserSchema>, by: AuthUser) {
  const user = await managed(id);
  if (id === by.id) throw new AppError(409, 'SELF_CHANGE', 'אי אפשר לשנות את התפקיד או להשבית את המשתמש של עצמך');
  const before = rolesOf(user);
  const primary = input.role ?? (user.role as Role);
  const extras = extrasOf(primary, input.extraRoles ?? user.extraRoles.map((x) => x.role as Role));
  const after = [primary, ...extras.map((x) => x.role)];
  const roleChanges = before.join() !== after.join();
  const losesAdmin = before.includes(ADMIN_ROLE) && !after.includes(ADMIN_ROLE);
  if (losesAdmin || input.active === false) await assertNotLastAdmin(user);
  // השבתה מבטלת גם קישור הפעלה פתוח, כדי שלא יחזור לעבוד אחרי הפעלה מחדש
  const updated = await prisma.appUser.update({
    where: { id },
    data: {
      role: primary, active: input.active, extraRoles: { deleteMany: {}, create: extras },
      ...(input.active === false ? { inviteTokenHash: null, inviteExpiresAt: null } : {}),
    },
    include: withRoles,
  });
  if (roleChanges || input.active === false) await revokeSessions(id);
  if (roleChanges) await logEvent('ROLE_CHANGED', by, `${user.name}: ${before.join(', ')} -> ${after.join(', ')}`);
  if (input.active !== undefined && input.active !== user.active) await logEvent(input.active ? 'USER_ENABLED' : 'USER_DISABLED', by, user.name);
  return accountDto(updated);
}

/** איפוס: מבטל סיסמה, אימות וסשנים, ויוצר קישור הפעלה חדש */
export async function reissueInvite(id: number, by: AuthUser | null) {
  const user = await managed(id);
  if (by && id === by.id) throw new AppError(409, 'SELF_CHANGE', 'את הסיסמה שלך מחליפים בעמוד "החשבון שלי"');
  await assertNotLastAdmin(by ? user : { ...user, active: false });
  const { token, data } = invite();
  await prisma.appUser.update({
    where: { id },
    data: { ...data, passwordHash: null, totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null, failedAttempts: 0, lockedUntil: null },
  });
  await revokeSessions(id);
  await logEvent('INVITE_REISSUED', by, user.name);
  return { activationLink: activationLink(token) };
}

// ---------- הפעלת חשבון ----------

const badLink = () => new AppError(404, 'BAD_INVITE', 'הקישור אינו תקף או שפג תוקפו. יש לבקש קישור חדש ממנהל המערכת');

async function invited(token: string) {
  const user = await prisma.appUser.findUnique({ where: { inviteTokenHash: sha256(token) } });
  if (!user || !user.active || !user.inviteExpiresAt || user.inviteExpiresAt < new Date()) throw badLink();
  return user;
}

export async function activationInfo(token: string) {
  const user = await invited(token);
  return { name: user.name, email: user.email, minPassword: MIN_PASSWORD };
}

/** שלב 1: בחירת סיסמה, וקבלת סוד לאפליקציית האימות */
export async function activatePassword(token: string, password: string) {
  const user = await invited(token);
  const problem = passwordProblem(password, user);
  if (problem) throw new AppError(400, 'VALIDATION', problem, { fields: { password: problem } });
  const secret = newTotpSecret();
  await prisma.appUser.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), totpSecret: encrypt(secret), totpEnabledAt: null, totpLastStep: null } });
  return { secret, uri: otpauthUri(secret, user.email ?? user.name) };
}

const normalizeRecovery = (code: string) => code.replace(/[\s-]/g, '').toLowerCase();

/** שלב 2: קוד מהאפליקציה. רק אז החשבון פעיל, והקישור נשרף. קודי השחזור מוצגים פעם אחת */
export async function activateConfirm(token: string, code: string) {
  const user = await invited(token);
  const step = user.totpSecret ? matchTotp(decrypt(user.totpSecret), code, null) : null;
  if (step === null) throw new AppError(400, 'VALIDATION', 'הקוד שגוי', { fields: { code: 'הקוד שגוי. בדקו שהשעה בטלפון מדויקת' } });
  const codes = Array.from({ length: RECOVERY_CODES }, () => randomToken(8).toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, 10));
  const { count } = await prisma.appUser.updateMany({
    where: { id: user.id, inviteTokenHash: sha256(token) },
    data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: JSON.stringify(codes.map(sha256)), inviteTokenHash: null, inviteExpiresAt: null, failedAttempts: 0, lockedUntil: null },
  });
  if (!count) throw badLink();
  await logEvent('ACTIVATED', { id: user.id, name: user.name, role: user.role as Role });
  return { recoveryCodes: codes };
}

// ---------- כניסה וסשנים ----------

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'יש להזין מייל').max(200),
  password: z.string().min(1, 'יש להזין סיסמה').max(200),
  code: z.string().trim().min(6, 'יש להזין קוד').max(20),
});
/** מצב בדיקות: בלי קוד */
export const testLoginSchema = loginSchema.omit({ code: true });

/** המשתמש שמאחורי מייל מורשה. נוצר בכניסה הראשונה, לשיוך פעולות ליומן */
async function testUser(email: string) {
  const existing = await prisma.appUser.findUnique({ where: { email } });
  if (existing) return existing;
  const short = email.split('@')[0];
  const taken = await prisma.appUser.findFirst({ where: { name: short } });
  return prisma.appUser.create({ data: { email, name: taken ? email : short, role: ADMIN_ROLE } });
}

/** ניסיונות כושלים לפי מייל, גם למייל שלא קיים, כדי שהנעילה לא תגלה אילו חשבונות קיימים */
const failures = new Map<string, { count: number; until: number }>();
export const resetLoginFailures = () => failures.clear();

const wrong = () => new AppError(401, 'BAD_CREDENTIALS', 'פרטי הכניסה שגויים');
const locked = () => new AppError(429, 'LOCKED', `יותר מדי ניסיונות כושלים. נסו שוב בעוד ${LOCK_MINUTES} דקות`);
let dummyHash: Promise<string> | null = null;

export async function login(input: z.infer<typeof testLoginSchema> & { code?: string }, meta: { ip: string | null; userAgent: string | null }) {
  const now = Date.now();
  const seen = failures.get(input.email);
  if (seen && seen.count >= MAX_FAILURES && seen.until > now) throw locked();
  // מצב בדיקות: סיסמה אחת מהסביבה, ורק למיילים שברשימה
  const testOk = isTest() && loginEmails().includes(input.email) && sha256(input.password) === sha256(process.env.LOGIN_PASSWORD ?? '');
  const user = testOk ? await testUser(input.email) : await prisma.appUser.findUnique({ where: { email: input.email } });
  if (user?.lockedUntil && user.lockedUntil.getTime() > now) throw locked();

  // גם כשאין משתמש מחשבים hash, כדי שזמן התגובה לא יגלה אם המייל קיים
  const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? (await (dummyHash ??= hashPassword(randomToken()))));
  let step: number | null = null;
  let recovery: string[] | null = null;
  if (!isTest() && user && passwordOk && user.active && user.totpEnabledAt && user.totpSecret && user.role !== 'DEMO_ADMIN' && input.code) {
    step = matchTotp(decrypt(user.totpSecret), input.code, user.totpLastStep);
    if (step === null) {
      const codes = JSON.parse(user.recoveryCodes ?? '[]') as string[];
      const hash = sha256(normalizeRecovery(input.code!));
      if (codes.includes(hash)) recovery = codes.filter((c) => c !== hash);
    }
  }

  if (!user || !user.systemAccess || !(isTest() ? testOk && user.active : step !== null || recovery)) {
    const count = (seen && seen.until > now ? seen.count : 0) + 1;
    failures.set(input.email, { count, until: now + LOCK_MINUTES * 60_000 });
    if (user) {
      const attempts = user.failedAttempts + 1;
      await prisma.appUser.update({ where: { id: user.id }, data: attempts >= MAX_FAILURES ? { failedAttempts: 0, lockedUntil: new Date(now + LOCK_MINUTES * 60_000) } : { failedAttempts: attempts } });
    }
    await logEvent('LOGIN_FAILED', user ? { id: user.id, name: user.name, role: user.role as Role } : null, undefined, meta.ip);
    throw wrong();
  }

  failures.delete(input.email);
  // עדכון מותנה: אותו קוד לא פותח שני סשנים
  const { count } = await prisma.appUser.updateMany({
    where: { id: user.id, totpLastStep: user.totpLastStep, recoveryCodes: user.recoveryCodes },
    data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), ...(step !== null ? { totpLastStep: step } : recovery ? { recoveryCodes: JSON.stringify(recovery) } : {}) },
  });
  if (!count) throw wrong();
  const token = randomToken();
  await prisma.session.create({ data: { id: sha256(token), userId: user.id, expiresAt: new Date(now + sessionMaxMs()), ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) ?? null } });
  // כל כניסה מתחילה בלי בחירה: מי שיש לו כמה תפקידים בוחר מחדש
  const roles = sessionRoles(await prisma.appUser.findUniqueOrThrow({ where: { id: user.id }, include: withRoles }));
  const authUser: AuthUser = { id: user.id, name: user.name, roles, ...activeRole(roles, null) };
  await logEvent(recovery ? 'LOGIN_RECOVERY_CODE' : 'LOGIN', authUser, undefined, meta.ip);
  return { token, user: authUser };
}

/** מזהה משתמש מסשן. מנתק אחרי חוסר פעילות או אחרי משך מרבי */
export async function resolveSession(token: string, now = new Date()): Promise<(AuthUser & { sessionId: string }) | null> {
  const id = sha256(token);
  const s = await prisma.session.findUnique({ where: { id }, include: { user: { include: withRoles } } });
  if (!s || s.revokedAt) return null;
  if (s.expiresAt <= now || now.getTime() - s.lastSeenAt.getTime() > sessionIdleMs()) {
    await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
    return null;
  }
  const u = s.user;
  if (!u.active || !u.systemAccess || !canSignIn(u) || !isRole(u.role) || u.role === 'DEMO_ADMIN') return null;
  if (now.getTime() - s.lastSeenAt.getTime() > 30_000) await prisma.session.update({ where: { id }, data: { lastSeenAt: now } });
  const roles = sessionRoles(u);
  return { id: u.id, name: u.name, roles, ...activeRole(roles, s.activeRole), sessionId: id };
}

/** מעבר בין התפקידים של המשתמש, בתוך הסשן שלו */
export async function selectSessionRole(user: AuthUser, role: Role) {
  await prisma.session.update({ where: { id: user.sessionId! }, data: { activeRole: role } });
  await logEvent('ROLE_SELECTED', { ...user, role }, role);
}

export async function logout(token: string, by: AuthUser | null) {
  await prisma.session.updateMany({ where: { id: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  if (by) await logEvent('LOGOUT', by);
}

export const passwordChangeSchema = z.object({ current: z.string().min(1, 'יש להזין את הסיסמה הנוכחית'), next: z.string().min(1, 'יש להזין סיסמה חדשה') });

export async function changePassword(userId: number, input: z.infer<typeof passwordChangeSchema>, sessionId: string) {
  const user = await prisma.appUser.findUnique({ where: { id: userId } });
  if (!user?.passwordHash || !(await verifyPassword(input.current, user.passwordHash)))
    throw new AppError(400, 'VALIDATION', 'הסיסמה הנוכחית שגויה', { fields: { current: 'הסיסמה הנוכחית שגויה' } });
  const problem = passwordProblem(input.next, user);
  if (problem) throw new AppError(400, 'VALIDATION', problem, { fields: { next: problem } });
  await prisma.appUser.update({ where: { id: userId }, data: { passwordHash: await hashPassword(input.next) } });
  await revokeSessions(userId, sessionId);
  await logEvent('PASSWORD_CHANGED', { id: user.id, name: user.name, role: user.role as Role });
  return { ok: true };
}
