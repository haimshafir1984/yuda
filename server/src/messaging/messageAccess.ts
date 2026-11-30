/**
 * מי רואה הודעה בתיבת היוצאות: לפי האזור שממנו היא באה. תוכן ההודעה, הנמען ושם החבר
 * מגלים למשל מי נמצא בטיפול, ולכן הרשאת "הגדרות" לבדה לא מספיקה.
 * הודעה שאין לדעת מאיפה באה (כולל הודעה ידנית חופשית) מוצגת רק למי שרואה מידע סוציאלי.
 */
import { currentUser } from '../auth/context';
import { isReal } from '../auth/config';
import { Area, LEVEL, MATRIX } from '../auth/permissions';

interface MessageRef { templateKey: string | null; relatedType: string | null; candidateId: number | null }

export function areaOfMessage(m: MessageRef): Area {
  const key = m.templateKey ?? '';
  // שפ"ח קודם לכל: תבנית טיפולית נשארת טיפולית גם אם נשלחה ידנית בהקשר אחר
  if (/^(treatment|therapist)\./.test(key) || m.relatedType === 'TREATMENT' || m.relatedType === 'THERAPIST_REPORT') return 'treatments';
  if (/^finance\./.test(key) || m.relatedType === 'EXPENSE_ORDER') return 'finance';
  if (/^vendor\./.test(key) || m.relatedType === 'VENDOR') return 'vendors';
  if (/^intake\./.test(key) || m.candidateId !== null) return 'intake';
  if (/^(registration|workshop)\./.test(key) || ['REGISTRATION', 'WORKSHOP', 'SOON'].includes(m.relatedType ?? '')) return 'workshops';
  return 'socialWork';
}

export function canSeeMessage(m: MessageRef) {
  const u = currentUser();
  return !!u && MATRIX[u.role][areaOfMessage(m)] >= LEVEL.VIEW;
}

const PERSONAL_LINK = /(\/(?:invite|meeting|questionnaire|form|rsvp|therapist-report|treatment-feedback|activate)\/)[A-Za-z0-9_-]{12,}/g;

/**
 * קישור אישי מאפשר לפעול בשם מי שקיבל אותו, ולכן במצב אמיתי הוא לא מוצג לאף אחד.
 * בהדגמה הוא נשאר, כדי שאפשר יהיה להציג את התהליך בלי ספק שליחה.
 */
export const redactLinks = (text: string) => (isReal() ? text.replace(PERSONAL_LINK, '$1[קישור אישי מוסתר]') : text);
