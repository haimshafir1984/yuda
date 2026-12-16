/**
 * ברירות המחדל של הכספים, לפי הרשימות באפיון: שני הגופים הפיננסיים הקיימים, וקטגוריות ותתי קטגוריות.
 * בטוח להרצה חוזרת: מוסיף רק את מה שחסר. תתי קטגוריות אפשר לערוך, ולכן הטעינה רצה רק כשאין עדיין אף אחת.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';

export const CATEGORIES = { GENERAL: 'הוצאות כלליות', ACTIVITY: 'הוצאות פר פעילות', TREATMENT: 'הוצאות פר שפ"ח', ASSISTANCE: 'הוצאות סיוע' } as const;
export type Category = keyof typeof CATEGORIES;

const BODIES = ['דולה ומשקה', 'ארץ זרועה'];

const GENERAL: Record<string, string[]> = {
  'כח אדם': ['משכורת', 'בונוסים', 'מתנות לעובדים', 'גיבוש צוות', 'נסיעות'],
  חשבונות: ['שכירות', 'ארנונה', 'טלפון נייד', 'אינטרנט', 'חשמל', 'מים', 'גז'],
  תחזוקה: ['ניהול תחזוקה', 'גינון', 'תחזוקה'],
  ציוד: ['ציוד מטבח', 'חד פעמי', 'חומרי ניקוי', 'ציוד תחזוקה', 'שתילים', 'ציוד גינון וחוץ', 'ציוד משרדי', 'ציוד כללי', 'עצים לאח', 'ריהוט', 'מוצרי חשמל'],
  אוכל: ['ניהול מטבח', 'שירותי בישול', 'מזון שוטף (שאינו משויך לאירוע)', 'כיבוד (שאינו משויך לאירוע)'],
  'כספים וחוק': ['ניהול רכש', 'הנהלת חשבונות', 'רו"ח', 'בקרת כספים', 'ביטוח', 'יעוץ משפטי', 'יעוץ', 'אגרות', 'עמלות'],
  'מערכות ומחשוב': ['שירותים דיגיטליים', 'ציוד דיגיטלי', 'שירותי מחשוב ותוכנה'],
  'שיווק ופרסום': ['גרפיקה', 'הדפסות', 'יצירת תוכן', 'צילום כללי (לא פר אירוע)', 'הקמת ותחזוקה אתר', 'שירותי שיווק'],
  שונות: ['מתנות לתורמים'],
};

const ACTIVITY = [
  'מלגת סטודנט', 'מלגת צא ולמד', 'הרצאה (שכר מרצה)', 'הופעה / מוסיקה / תוכן (שכר אמן)', 'תפאורה', 'סאונד', 'צילום',
  'שירות משלים באירוע', 'חומרים וציוד לסדנה', 'כיבוד, אוכל ושתיה לסדנה / אירוע', 'אלכוהול לאירוע', 'אחראי אירוע', 'השכרת מקום',
];

/** תתי קטגוריות שהמערכת משתמשת בהן בעצמה: אפשר לשנות להן שם, אבל לא למחוק */
export const SYSTEM_SUBCATEGORIES = {
  THERAPIST_FEE: { category: 'TREATMENT', name: 'שכר מטפל' },
  ASSISTANCE_GRANT: { category: 'ASSISTANCE', name: 'מלגת סיוע' },
  VOLUNTEER_LINKED: { category: 'ASSISTANCE', name: 'מלגת סיוע תמורת התנדבות שקשורה לפעילות' },
  VOLUNTEER_UNLINKED: { category: 'ASSISTANCE', name: 'מלגת סיוע תמורת התנדבות שאינה פר פעילות' },
  STUDIES_GRANT: { category: 'ASSISTANCE', name: 'מלגת לימודים מיוחדת' },
  MEMBER_BILL: { category: 'ASSISTANCE', name: 'תשלום חשבון של חבר' },
  STUDY_VOUCHERS: { category: 'GENERAL', name: 'שוברי צא ולמד (בתי עסק)' },
} as const;
export type SystemKey = keyof typeof SYSTEM_SUBCATEGORIES;

export async function systemSubcategory(key: SystemKey, db: Prisma.TransactionClient = prisma) {
  const found = await db.expenseSubcategory.findUnique({ where: { systemKey: key } });
  return found ?? db.expenseSubcategory.create({ data: { ...SYSTEM_SUBCATEGORIES[key], systemKey: key } });
}

export async function ensureFinanceDefaults() {
  if (!(await prisma.financialBody.count())) for (const name of BODIES) await prisma.financialBody.create({ data: { name } });
  if (!(await prisma.expenseSubcategory.count({ where: { systemKey: null } }))) {
    const rows = [
      ...Object.entries(GENERAL).flatMap(([groupName, names]) => names.map((name) => ({ category: 'GENERAL', groupName, name }))),
      ...ACTIVITY.map((name) => ({ category: 'ACTIVITY', groupName: null, name })),
    ];
    for (const row of rows) await prisma.expenseSubcategory.create({ data: row });
  }
  for (const key of Object.keys(SYSTEM_SUBCATEGORIES) as SystemKey[]) await systemSubcategory(key);
}
