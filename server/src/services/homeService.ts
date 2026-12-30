import { currentUser } from '../auth/context';
import { Area, LEVEL, Level, MATRIX, REQUEST_SCOPE, Role } from '../auth/permissions';
import { AppError } from '../errors';
import { parseDateOnly, todayDateOnly } from '../lib/dates';
import { prisma } from '../db';
import { inactiveCandidates } from './memberStatusService';
import { staleCandidatesCount } from './studyService';
import { pendingBenefitsCount } from './studyVoucherService';

/**
 * המסך הראשי: מה ממתין לטיפול של המשתמש. כל פריט מופיע רק למי שיכול לפעול עליו (עריכה, ובאישורים ניהול),
 * כי צפייה בלבד היא לא משימה. הספירה היא מספרים בלבד, בלי פרטים של אף אחד.
 */
export interface PendingItem { key: string; label: string; count: number; to: string }

interface Source {
  key: string;
  label: string;
  to: string;
  area: Area;
  level: Level;
  /** תפקידים שלא מקבלים את הפריט גם כשיש להם הרשאה באזור */
  not?: Role[];
  count: (role: Role) => Promise<number>;
}

const SOURCES: Source[] = [
  { key: 'intake', label: 'בקשות הצטרפות חדשות', to: '/intake', area: 'intake', level: LEVEL.EDIT, count: () => prisma.candidate.count({ where: { status: 'NEW' } }) },
  { key: 'requests', label: 'פניות ובקשות סיוע חדשות', to: '/requests', area: 'requests', level: LEVEL.EDIT,
    count: (role) => prisma.serviceRequest.count({ where: { status: 'NEW', ...(REQUEST_SCOPE[role] ? { type: REQUEST_SCOPE[role] } : {}) } }) },
  { key: 'complaints', label: 'דיווחים ותלונות חדשים', to: '/complaints', area: 'socialWork', level: LEVEL.EDIT, count: () => prisma.complaint.count({ where: { status: 'NEW' } }) },
  { key: 'contacts', label: 'פניות חדשות מטופס "יצירת קשר" באתר', to: '/contact-messages', area: 'settings', level: LEVEL.EDIT, count: () => prisma.contactMessage.count({ where: { status: 'NEW' } }) },
  { key: 'orders', label: 'הזמנות הוצאה שממתינות לאישור', to: '/expense-orders', area: 'orders', level: LEVEL.MANAGE, count: () => prisma.expenseOrder.count({ where: { status: 'PENDING' } }) },
  { key: 'scholarships', label: 'מועמדויות חדשות לתכנית המלגות', to: '/scholarships', area: 'workshops', level: LEVEL.EDIT, not: ['PROGRAM_COORDINATOR'],
    count: () => prisma.scholarshipCandidate.count({ where: { status: 'NEW', cycle: { hiddenAt: null } } }) },
  { key: 'study-candidates', label: 'מועמדויות חדשות למועדון צא ולמד', to: '/study', area: 'workshops', level: LEVEL.EDIT, not: ['PROGRAM_COORDINATOR'],
    count: () => prisma.studyClubCandidate.count({ where: { status: 'PENDING' } }) },
  { key: 'study-stale', label: 'מועמדויות למועדון צא ולמד שממתינות יותר משלושה ימים', to: '/study', area: 'workshops', level: LEVEL.EDIT, not: ['PROGRAM_COORDINATOR'], count: () => staleCandidatesCount() },
  { key: 'study-benefits', label: 'הטבות צא ולמד שממתינות לתיאום', to: '/study', area: 'workshops', level: LEVEL.EDIT, not: ['PROGRAM_COORDINATOR'], count: () => pendingBenefitsCount() },
  { key: 'study-registrations', label: 'הרשמות לסדרות צא ולמד שממתינות לאישור', to: '/study', area: 'workshops', level: LEVEL.EDIT, not: ['PROGRAM_COORDINATOR'],
    count: () => prisma.studySeriesRegistration.count({ where: { status: 'PENDING', series: { hiddenAt: null } } }) },
  // הסטטוס לא חוזר לבד: אחרי תאריך הסיום צריך שאיש צוות יחליט
  { key: 'removals', label: 'הרחקות שתאריך הסיום שלהן עבר', to: '/members', area: 'members', level: LEVEL.EDIT,
    count: () => prisma.memberRemoval.count({ where: { kind: { in: ['TEMPORARY', 'CONDITIONAL'] }, returnedAt: null, endDate: { lt: parseDateOnly(todayDateOnly()) } } }) },
  // באפיון "איש צוות שיוגדר כאחראי", ולא הוגדר מי: מוצג לכל מי שעורך חברים
  { key: 'inactive', label: 'חברים בלי פעילות מתועדת שנה: לבדוק', to: '/members?report=inactive', area: 'members', level: LEVEL.EDIT, count: async () => (await inactiveCandidates()).length },
];

const OPEN_STATUSES = ['NEW', 'REVIEW', 'WAITING_INFO', 'IN_PROGRESS'];
const REQUEST_TYPE_LABELS: Record<string, string> = {
  SUPPORT: 'תמיכה וליווי', RIGHTS: 'מיצוי זכויות', PSYCH_EXTERNAL: 'טיפול פסיכולוגי חיצוני', HEALTH: 'ייעוץ בריאות', FAMILY_MEDIATION: 'גישור או סיוע בקשר משפחתי', BUREAUCRATIC: 'סיוע בירוקרטי', OTHER: 'אחר',
};
const THRESHOLD_KEY = 'home.bureaucracyThreshold';
/** האפיון: "ממספר מסוים" המספר של הפנינג בירוקרטיה באדום. המספר לא הוגדר, ולכן ברירת מחדל שאפשר לשנות */
export const DEFAULT_BUREAUCRACY_THRESHOLD = 10;

export async function getBureaucracyThreshold(): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { key: THRESHOLD_KEY } });
  const n = row ? Number(row.value) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_BUREAUCRACY_THRESHOLD;
}

export async function saveBureaucracyThreshold(value: number) {
  await prisma.appSetting.upsert({ where: { key: THRESHOLD_KEY }, create: { key: THRESHOLD_KEY, value: String(value) }, update: { value: String(value) } });
  return { threshold: await getBureaucracyThreshold() };
}

/** פניות פתוחות לפי סוג, במספרים בלבד. מי שיש לו גישה לפניות (ואחות ומגשר רק לקטגוריה שלהם). null כשאין הרשאה */
export async function requestsOverview() {
  const user = currentUser();
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'יש להיכנס למערכת');
  if (MATRIX[user.role].requests < LEVEL.VIEW) return { visible: false as const, items: [], threshold: null, total: 0 };
  const scope = REQUEST_SCOPE[user.role];
  const rows = await prisma.serviceRequest.groupBy({ by: ['type'], where: { status: { in: OPEN_STATUSES }, ...(scope ? { type: scope } : {}) }, _count: { _all: true } });
  const threshold = await getBureaucracyThreshold();
  const items = Object.entries(REQUEST_TYPE_LABELS)
    .map(([type, label]) => ({ type, label, count: rows.find((r) => r.type === type)?._count._all ?? 0 }))
    .filter((i) => !scope || i.type === scope || i.count > 0)
    .map((i) => ({ ...i, alert: i.type === 'BUREAUCRATIC' && i.count >= threshold }));
  return { visible: true as const, items, threshold, total: items.reduce((n, i) => n + i.count, 0) };
}

export async function pendingForMe(): Promise<{ items: PendingItem[] }> {
  const user = currentUser();
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'יש להיכנס למערכת');
  const mine = SOURCES.filter((s) => MATRIX[user.role][s.area] >= s.level && !s.not?.includes(user.role));
  const items = await Promise.all(mine.map(async (s) => ({ key: s.key, label: s.label, to: s.to, count: await s.count(user.role) })));
  return { items };
}
