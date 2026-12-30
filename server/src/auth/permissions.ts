/**
 * הרשאות לפי תפקיד. כניסה להדגמה היא בלי סיסמה, אבל ההרשאות נאכפות בשרת.
 * מבנה זה מאפשר להוסיף סיסמאות והרשאות מותאמות אישית בהמשך בלי לשנות את האכיפה.
 */
export const ROLES = [
  'DEMO_ADMIN', // להדגמה בלבד, לא חלק מהאפיון. יוסר לפני עלייה לאוויר
  'GENERAL_MANAGER',
  'FINANCE_MANAGER',
  'LEAD_SOCIAL_WORKER',
  'SOCIAL_WORKER',
  'NURSE',
  'IDENTITY_COORDINATOR',
  'WORKSHOP_MANAGER',
  'MEDIATOR',
  'PROGRAM_COORDINATOR',
  'INTAKE_COORDINATOR',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  DEMO_ADMIN: 'הדגמה: רואה הכל',
  GENERAL_MANAGER: 'מנהל כללי',
  FINANCE_MANAGER: 'מנהלת כספים',
  LEAD_SOCIAL_WORKER: 'עו"סית ראשית',
  SOCIAL_WORKER: 'עו"סית',
  NURSE: 'אחות',
  IDENTITY_COORDINATOR: 'רכז תחום זהות',
  WORKSHOP_MANAGER: 'רכז אירועים',
  MEDIATOR: 'מגשר / איש חינוך',
  PROGRAM_COORDINATOR: 'רכז תכנית / סדנה / אירוע',
  INTAKE_COORDINATOR: 'רכז קבלה',
};

export type Area = 'members' | 'workshops' | 'treatments' | 'requests' | 'socialWork' | 'settings' | 'intake' | 'forms' | 'family' | 'vendors' | 'finance' | 'orders' | 'reports';
export const AREA_LABEL: Record<Area, string> = {
  members: 'חברים',
  workshops: 'סדנאות ואירועים',
  treatments: 'שפ"ח',
  requests: 'פניות ובקשות סיוע',
  socialWork: 'אזור סוציאלי (תכניות, ייעוץ, תלונות)',
  settings: 'הגדרות',
  intake: 'קבלת חברים',
  forms: 'שאלונים ומשובים',
  family: 'קשר משפחתי',
  vendors: 'ספקים',
  finance: 'כספים (הוצאות והכנסות)',
  orders: 'הזמנת הוצאות',
  reports: 'דוחות',
};

/** 0 אין גישה, 1 צפייה, 2 עריכה, 3 ניהול (כולל אישורים) */
export type Level = 0 | 1 | 2 | 3;
export const LEVEL = { NONE: 0, VIEW: 1, EDIT: 2, MANAGE: 3 } as const;

const m = (members: Level, workshops: Level, treatments: Level, requests: Level, socialWork: Level, settings: Level, intake: Level, forms: Level, family: Level = 0, vendors: Level = 0, finance: Level = 0, orders: Level = 0, reports: Level = 0): Record<Area, Level> => ({
  members, workshops, treatments, requests, socialWork, settings, intake, forms, family, vendors, finance, orders, reports,
});

/**
 * לפי טבלת ההרשאות באפיון. המנהל הכללי ורכזי התחומים לא רואים מידע סוציאלי אישי
 * (שפ"ח, פניות, תכניות אישיות, ייעוץ, תלונות, הערות עו"ס). מתוך הכספים נבנו הספקים וההוצאות.
 * כספים: מנהל כללי ומנהלת כספים. הזמנת הוצאות: גם מי שמנהל פעילויות (רכזי תחומים ורכז פעילות ספציפית).
 * ספקים: ניהול = כל הספקים. עריכה (עו"סיות) = ספקי טיפול בלבד. רכזי תחומים: "הספקים של האירועים שלו"
 * מסומן באפיון לבדיקה ועוד אין קשר בין ספק לאירוע, ולכן בינתיים אין להם גישה.
 */
export const MATRIX: Record<Role, Record<Area, Level>> = {
  // שאלונים: כל איש צוות יוצר טיוטה (2). הפצה, נעילה ותוצאות: ניהול (3). האפיון משאיר את זה לאישור
  //                          חברים סדנאות שפ"ח פניות סוציאלי הגדרות קבלה שאלונים משפחה ספקים כספים הזמנות דוחות
  // דוחות: מספרים בלבד. שורות של שירותים סוציאליים מסוננות בשירות לפי האזור של המבקש
  DEMO_ADMIN: m(3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3),
  GENERAL_MANAGER: m(3, 3, 0, 0, 0, 3, 3, 3, 0, 3, 3, 3, 1),
  FINANCE_MANAGER: m(0, 1, 0, 0, 0, 0, 0, 2, 0, 3, 3, 3),
  LEAD_SOCIAL_WORKER: m(2, 1, 3, 3, 3, 1, 1, 3, 3, 2, 0, 0, 1),
  SOCIAL_WORKER: m(2, 1, 2, 2, 2, 0, 0, 2, 2, 2, 0, 0, 1),
  NURSE: m(1, 0, 0, 2, 0, 0, 0, 2),
  IDENTITY_COORDINATOR: m(2, 3, 0, 0, 0, 0, 1, 3, 0, 0, 0, 2, 1),
  WORKSHOP_MANAGER: m(2, 3, 0, 0, 0, 0, 1, 3, 0, 0, 0, 2, 1),
  MEDIATOR: m(2, 2, 0, 2, 0, 0, 0, 2, 2, 0, 0, 0, 1),
  PROGRAM_COORDINATOR: m(1, 2, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2),
  INTAKE_COORDINATOR: m(1, 1, 0, 0, 0, 0, 3, 2, 0, 0, 0, 0, 1),
};

/** האם לתפקיד יש גישה למידע סוציאלי אישי */
export const seesSocial = (role: Role) => MATRIX[role].socialWork > 0;

/** פניות שאחות ומגשר רואים ועורכים: רק מהקטגוריה שלהם */
export const REQUEST_SCOPE: Partial<Record<Role, string>> = { NURSE: 'HEALTH', MEDIATOR: 'FAMILY_MEDIATION' };

export const isRole = (v: string): v is Role => (ROLES as readonly string[]).includes(v);
export const permissionsOf = (role: Role) => MATRIX[role];

/** סדר חשוב: הכללים הספציפיים קודם */
const AREA_RULES: [RegExp, Area | 'staff' | 'familyFinance'][] = [
  // כספי קשר משפחתי (סכומים בלבד): מי שרואה את האזור או את הכספים
  [/^\/family-finance$/, 'familyFinance'],
  // תכניות אישיות בתוך האזור: מידע של עו"ס, ולכן לא לפי הרשאת קשר משפחתי
  [/^\/family\/plans$/, 'socialWork'],
  [/^\/members\/\d+\/(treatments|treatment-copay|treatment-exceptions)$/, 'treatments'],
  [/^\/members\/\d+\/(social-work|care)$/, 'socialWork'],
  // מלגות בכרטיס חבר: לפי הרשאת התכניות, ולא לכל מי שרואה חברים
  [/^\/members\/\d+\/(scholarships|mutual)$/, 'workshops'],
  [/^\/intake(\/|$)/, 'intake'],
  [/^\/family(\/|$)/, 'family'],
  [/^\/members\/\d+\/family$/, 'family'],
  [/^\/bureaucracy(\/|$)/, 'socialWork'],
  [/^\/(forms|forms-meta|bank-questions)(\/|$)/, 'forms'],
  [/^\/(partnerships|social-events)(\/|$)/, 'socialWork'],
  [/^\/members\/\d+\/(notes|complaints)$/, 'socialWork'],
  // גישור משפחתי ומפגשי הורים חיצוניים הם חלק מאזור "קשר משפחתי" באפיון
  [/^\/members\/\d+\/mediations$/, 'family'],
  [/^\/(mediations|external-parent-meetings)(\/|$)/, 'family'],
  [/^\/complaints(\/|$)/, 'socialWork'],
  [/^\/messages\/(send|send-options)$/, 'members'],
  [/^\/members\/\d+\/service-requests$/, 'requests'],
  // רשימה מפורשת: תת-נתיב חדש בכרטיס חבר בלי כלל משלו נחסם, ולא יורש את הרשאת אזור החברים
  [/^\/members(\/reports\/inactive|\/import(\/preview)?|\/\d+(\/(preferences|activity|shabbat|workshop-payments|session-attendance|exceptions|restrictions(\/\d+)?|status|activity-confirmed|hide|unhide|removals(\/\d+\/return)?|staff-notes|manual-exceptions|intake|probations(\/\d+\/(notes|end))?))?)?$/, 'members'],
  [/^\/(workshops|sessions|questions|registrations)(\/|$)/, 'workshops'],
  [/^\/removed\//, 'workshops'],
  // התחשבנות עם בתי עסק היא כסף ויוצרת הוצאה: לפי הרשאת הכספים
  [/^\/study\/voucher-payments$/, 'finance'],
  [/^\/(soon|proposals|workshop-settings|shabbat-meals|series-programs|scholarships|mutual|study)(\/|$)/, 'workshops'],
  [/^\/members\/\d+\/study$/, 'workshops'],
  [/^\/(treatments|therapists|treatment-reports|treatment-tasks|social-reports|treatment-intakes|therapist-reports|treatment-feedback-templates|treatment-snapshot|files)(\/|$)/, 'treatments'],
  [/^\/(service-requests|request-questions)(\/|$)/, 'requests'],
  [/^\/(vendors|vendor-uploads|vendor-domains)(\/|$)/, 'vendors'],
  [/^\/reports(\/|$)/, 'reports'],
  [/^\/finance(\/|$)/, 'finance'],
  [/^\/expense-orders(\/|$)/, 'orders'],
  [/^\/(social-work|plans|consultations|care-entries|care-referrals|care-meta)(\/|$)/, 'socialWork'],
  [/^\/(service-meta|treatment-meta|workshop-coordinators)$/, 'staff'],
  // המסך הראשי: כל איש צוות מזוהה. הסינון לפי התפקיד הפעיל נעשה בשירות
  [/^\/home\/(pending|requests-overview)$/, 'staff'],
  [/^\/home\/bureaucracy-threshold$/, 'settings'],
  [/^\/messages(\/|$)/, 'settings'],
  // פניות "יצירת קשר" מהאתר. מי מטפל בהן עוד לא הוגדר באפיון, ולכן בינתיים לפי הרשאת ההגדרות
  [/^\/contact-messages(\/|$)/, 'settings'],
  [/^\/(users|access-log|staff)(\/|$)/, 'settings'],
];

/**
 * הצורה היחידה שמתקבלת: קטעים באותיות קטנות, ומזהים בספרות רגילות.
 * Express מתאים גם לוכסן בסוף, אותיות גדולות ומזהים כמו 0x5 או %35, ואילו כללי ההרשאה לא.
 * בלי הבדיקה הזאת הבקשה הייתה מגיעה לפעולה עם כלל הרשאה אחר.
 */
const CANONICAL = /^(\/([a-z]+(-[a-z]+)*|[1-9]\d{0,14}))+$/;
const CANONICAL_EXCEPTIONS = [/^\/treatment-feedback-templates\/(START|MID|END)$/];
export const isCanonicalPath = (path: string) => CANONICAL.test(path) || CANONICAL_EXCEPTIONS.some((re) => re.test(path));

export const areaOfPath = (path: string): Area | 'staff' | 'familyFinance' | null => AREA_RULES.find(([re]) => re.test(path))?.[1] ?? null;

/** פעולות שדורשות הרשאת ניהול: סטטוס תשלום, ניהול מטפלים, פרסום סדנה */
const MANAGE_ROUTES: { method: string; re: RegExp }[] = [
  { method: 'PATCH', re: /^\/treatment-reports\/\d+\/payment$/ },
  { method: 'POST', re: /^\/therapists$/ },
  { method: 'POST', re: /^\/staff$/ },
  { method: 'PUT', re: /^\/therapists\/\d+$/ },
  { method: 'POST', re: /^\/workshops\/\d+\/publish$/ },
  { method: 'POST', re: /^\/members\/import(\/preview)?$/ },
  { method: 'POST', re: /^\/workshops\/\d+\/unpublish$/ },
  { method: 'POST', re: /^\/(members|workshops)\/\d+\/(hide|unhide)$/ },
  // תכניות שהוסרו: גם צפייה ברשימה דורשת ניהול
  { method: 'GET', re: /^\/removed\/[a-z]+$/ },
  { method: 'POST', re: /^\/removed\/[a-z]+\/\d+\/(hide|unhide)$/ },
  { method: 'PUT', re: /^\/care-meta\/quota$/ },
  { method: 'PUT', re: /^\/home\/bureaucracy-threshold$/ },
  // ניהול משתמשים ויומן הגישה: גם צפייה דורשת ניהול
  { method: 'GET', re: /^\/(users|access-log)$/ },
  { method: 'POST', re: /^\/users(\/quick|\/\d+\/invite)?$/ },
  { method: 'PATCH', re: /^\/users\/\d+(\/quick)?$/ },
  { method: 'PUT', re: /^\/treatment-feedback-templates\/[A-Z]+$/ },
  { method: 'PUT', re: /^\/therapist-reports\/smat-contact$/ },
  { method: 'PUT', re: /^\/workshop-settings$/ },
  { method: 'PUT', re: /^\/bureaucracy\/threshold$/ },
  { method: 'POST', re: /^\/vendor-domains$/ },
  { method: 'PUT', re: /^\/vendor-domains\/\d+$/ },
  { method: 'POST', re: /^\/forms\/\d+\/(distribute|close|send)$/ },
];

export const requiredLevel = (method: string, path: string): Level => {
  if (MANAGE_ROUTES.some((r) => r.method === method && r.re.test(path))) return LEVEL.MANAGE;
  return method === 'GET' || method === 'HEAD' ? LEVEL.VIEW : LEVEL.EDIT;
};
