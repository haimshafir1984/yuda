/**
 * SMS דרך TextMe (https://docs.textme.co.il/he/). ההגדרות רק ממשתני סביבה של השרת, לא מהקוד ולא מ-Git.
 * ברירת המחדל חסומה: בלי SMS_MODE=live לא יוצאת אף הודעה.
 * off (ברירת מחדל): אין שום פנייה ל-TextMe. test: בדיקת מבנה מול /api/test, בלי שליחה ובלי חיוב.
 * live: שליחה אמיתית, רק למספרים ב-SMS_ALLOWLIST ועד המכסה היומית.
 */
import { prisma } from '../db';
import { normalizePhone } from '../lib/phone';
import { getProvider, MessageProvider, NotSent, setProvider } from './provider';

const API = 'https://my.textme.co.il/api';

export interface SmsConfig {
  token: string;
  username: string;
  sender: string;
  mode: 'off' | 'test' | 'live';
  /** מספרים שמותר לשלוח אליהם */
  allow: string[];
  /** לשלוח לכל מספר (SMS_ALLOWLIST=*) */
  allowAll: boolean;
  dailyLimit: number;
  perNumberLimit: number;
}

const limit = (raw: string | undefined, fallback: number) => (raw?.trim() && Number(raw) >= 0 ? Math.floor(Number(raw)) : fallback);

/** בלי טוקן, שם משתמש ושם שולח אין חיבור ל-SMS, וההתנהגות נשארת כמו קודם */
export function smsConfig(env: NodeJS.ProcessEnv = process.env): SmsConfig | null {
  const token = env.TEXTME_TOKEN?.trim();
  const username = env.TEXTME_USERNAME?.trim();
  const sender = env.SMS_SENDER?.trim();
  // שם שולח ב-TextMe: עד 11 אותיות באנגלית וספרות
  if (!token || !username || !sender || !/^[A-Za-z0-9]{1,11}$/.test(sender)) return null;
  const list = (env.SMS_ALLOWLIST ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    token,
    username,
    sender,
    mode: env.SMS_MODE === 'live' || env.SMS_MODE === 'test' ? env.SMS_MODE : 'off',
    allow: list.filter((s) => s !== '*').map(normalizePhone),
    // בהדגמה כל אחד נכנס בלי סיסמה, ולכן לא פותחים בה שליחה לכל מספר
    allowAll: list.includes('*') && env.AUTH_MODE === 'real',
    dailyLimit: limit(env.SMS_DAILY_LIMIT, 200),
    perNumberLimit: limit(env.SMS_PER_NUMBER_DAILY, 10),
  };
}

/** כמה הודעות SMS נשלחו היום: בסך הכול, או למספר אחד (כפי שנשמר בתיבת היוצאות) */
const sentToday = (toAddress?: string) => {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  return prisma.outboxMessage.count({ where: { channel: 'SMS', status: 'SENT', sentAt: { gte: since }, ...(toAddress && { toAddress }) } });
};

/** SMS עובר ל-TextMe, ומייל נשאר אצל הספק הקיים */
export function createSmsProvider(c: SmsConfig, base: MessageProvider, http: typeof fetch = fetch): MessageProvider {
  async function sendSms(to: string, message: string) {
    if (c.mode === 'off') throw new NotSent('שליחת SMS חסומה (SMS_MODE)');
    const phone = normalizePhone(to);
    if (!/^05\d{8}$/.test(phone)) throw new NotSent('לא מספר נייד תקין');
    if (c.mode === 'live') {
      if (!c.allowAll && !c.allow.includes(phone)) throw new NotSent('המספר לא ברשימת הנמענים המותרים (SMS_ALLOWLIST)');
      if ((await sentToday()) >= c.dailyLimit) throw new NotSent('נחסם: עברנו את מכסת ה-SMS היומית');
      if ((await sentToday(to)) >= c.perNumberLimit) throw new NotSent('נחסם: יותר מדי הודעות SMS למספר הזה היום');
    }
    let status: unknown;
    try {
      const res = await http(c.mode === 'live' ? API : `${API}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sms: { user: { username: c.username }, source: c.sender, destinations: { phone }, message } }),
        signal: AbortSignal.timeout(10_000),
      });
      // שגיאות של TextMe חוזרות עם HTTP 200, והתוצאה נמצאת בשדה status
      status = ((await res.json()) as { status?: unknown }).status;
    } catch {
      // ייתכן שההודעה כן התקבלה אצלם, ולכן לא מנסים שוב (כדי לא לשלוח ולחייב פעמיים)
      throw new NotSent('אין תשובה תקינה מ-TextMe. לא ינוסה שוב');
    }
    // 6 ו-999: תקלה זמנית אצלם, וההודעה תנוסה שוב
    if (status === 6 || status === 999) throw new Error(`תקלה זמנית ב-TextMe (${status})`);
    if (status !== 0) throw new NotSent(`TextMe דחתה את ההודעה (קוד ${String(status)})`);
    if (c.mode === 'test') throw new NotSent('מצב בדיקה: TextMe אישרה את ההודעה, ולא נשלחה');
  }

  return {
    name: c.mode === 'live' ? `${base.name}+textme` : base.name,
    emailInsteadOfSms: base.emailInsteadOfSms && c.mode !== 'live',
    send: (msg) => (msg.channel === 'SMS' ? sendSms(msg.to, msg.body) : base.send(msg)),
  };
}

/** נקרא בעליית השרת, אחרי הגדרת המייל */
export function setupSms() {
  const c = smsConfig();
  if (!c) {
    console.log('SMS: not configured (nothing is sent)');
    return;
  }
  setProvider(createSmsProvider(c, getProvider()));
  console.log(`SMS: TextMe, mode ${c.mode}${c.mode === 'live' ? `, ${c.allowAll ? 'to every number' : `only to ${c.allow.length} allowed number(s)`}, ${c.dailyLimit}/day` : ' (nothing is sent)'}`);
}
