/** הגדרות כלליות לסדנאות ואירועים: שעת התזכורת ונוסחי ברירת מחדל */
import { z } from 'zod';
import { prisma } from '../db';

export const DEFAULT_REMINDER_TIME = '08:00';

export const SETTING_LABELS = {
  reminderTime: 'שעת תזכורת הבוקר',
  dayBeforeReminderTime: 'שעת התזכורת יום לפני',
  rejectMessage: 'הודעת דחייה למי שלא מתאים לקריטריונים',
  completionMessage: 'הודעת "אנו שומרים לך מקום" בסיום רישום',
  acceptanceMessage: 'הודעה בסיום רישום לסדנה עם תהליך קבלה',
  closedMessage: 'הודעה כשהרישום סגור',
  cancelledMessage: 'הודעה אחרי ביטול השתתפות',
} as const;
export type SettingKey = keyof typeof SETTING_LABELS;

export const DEFAULTS: Record<SettingKey, string> = {
  reminderTime: DEFAULT_REMINDER_TIME,
  dayBeforeReminderTime: DEFAULT_REMINDER_TIME,
  rejectMessage: 'לצערנו הפעילות אינה מתאימה לך לפי הקריטריונים שהוגדרו. לשאלות ניתן לפנות למשרד.',
  completionMessage: 'ההרשמה התקבלה בהצלחה. אנחנו שומרים לך מקום (הדגמת POC בלבד).',
  acceptanceMessage: 'ההרשמה התקבלה ומחכה לאישור שלנו. נעדכן אותך.',
  closedMessage: 'ההרשמה סגורה.',
  cancelledMessage: 'אוקיי קיבלנו את הביטול, תודה שפינית מקום למישהו אחר',
};

const PREFIX = 'workshops.';
export const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export const settingsUpdateSchema = z.object({
  reminderTime: z.string().regex(timePattern, 'שעה לא תקינה').optional(),
  dayBeforeReminderTime: z.string().regex(timePattern, 'שעה לא תקינה').optional(),
  rejectMessage: z.string().trim().max(500).optional(),
  completionMessage: z.string().trim().max(500).optional(),
  acceptanceMessage: z.string().trim().max(500).optional(),
  closedMessage: z.string().trim().max(500).optional(),
  cancelledMessage: z.string().trim().max(500).optional(),
});

/** ערך ריק = ברירת המחדל של המערכת */
export async function workshopSettings(): Promise<Record<SettingKey, string>> {
  const rows = await prisma.appSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  const stored = new Map(rows.map((r) => [r.key.slice(PREFIX.length), r.value]));
  return Object.fromEntries((Object.keys(DEFAULTS) as SettingKey[]).map((k) => [k, stored.get(k) || DEFAULTS[k]])) as Record<SettingKey, string>;
}

export async function updateWorkshopSettings(input: z.infer<typeof settingsUpdateSchema>) {
  for (const [k, value] of Object.entries(input)) {
    if (value === undefined) continue;
    const key = PREFIX + k;
    await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return workshopSettings();
}
