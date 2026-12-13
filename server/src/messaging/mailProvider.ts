/**
 * שליחת מייל אמיתית ב-SMTP (ברירת מחדל: Google Workspace). ההגדרות רק ממשתני סביבה של השרת, לא מהקוד ולא מ-Git.
 * נשלח רק למי שברשימה MAIL_ALLOWLIST. SMS אין עדיין: הודעות SMS נשארות בתיבת היוצאות כ"לא נשלחו".
 */
import nodemailer, { SendMailOptions } from 'nodemailer';
import { demoProvider, MessageProvider, NotSent, OutgoingMessage, setProvider } from './provider';

export interface MailConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  fromName: string;
  replyTo: string | null;
  /** כתובות שמותר לשלוח אליהן */
  allow: string[];
  /** לשלוח לכל כתובת (MAIL_ALLOWLIST=*) */
  allowAll: boolean;
  /** עד שיש ספק SMS: מי שמעדיף SMS ויש לו מייל מקבל במייל */
  insteadOfSms: boolean;
}

export interface MailTransport {
  sendMail(mail: SendMailOptions): Promise<unknown>;
}

/** בלי SMTP_USER ו-SMTP_PASS אין שליחה אמיתית, וההתנהגות נשארת כמו בהדגמה */
export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  const user = env.SMTP_USER?.trim();
  // Google מציגה את סיסמת האפליקציה עם רווחים
  const pass = env.SMTP_PASS?.replace(/\s+/g, '');
  if (!user || !pass) return null;
  const list = (env.MAIL_ALLOWLIST ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    host: env.SMTP_HOST?.trim() || 'smtp.gmail.com',
    port: Number(env.SMTP_PORT) || 465,
    user,
    pass,
    fromName: env.MAIL_FROM_NAME?.trim() || 'החצר של יודה',
    replyTo: env.MAIL_REPLY_TO?.trim() || null,
    allow: list.filter((s) => s !== '*'),
    // בהדגמה כל אחד נכנס בלי סיסמה, ולכן לא פותחים בה שליחה לכל כתובת
    allowAll: list.includes('*') && env.AUTH_MODE === 'real',
    insteadOfSms: env.MAIL_INSTEAD_OF_SMS === '1',
  };
}

/** כתובת אחת בלבד: רשימה בשדה המייל לא תגיע לכמה נמענים */
const SINGLE_ADDRESS = /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** עברית מימין לשמאל, וקישורים לחיצים */
const toHtml = (body: string) =>
  `<div dir="rtl" style="text-align:right;white-space:pre-wrap;font-family:Arial,sans-serif">${escapeHtml(body).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)}</div>`;

export const smtpTransport = (c: MailConfig) =>
  nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465, auth: { user: c.user, pass: c.pass },
    // שרת מייל תקוע לא יתקע את הפעולה במערכת
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });

export function mailMessage(c: MailConfig, to: string, subject: string | null, body: string): SendMailOptions {
  return {
    from: { name: c.fromName, address: c.user },
    to: { name: '', address: to },
    ...(c.replyTo && { replyTo: c.replyTo }),
    subject: subject || `הודעה מ${c.fromName}`,
    text: body,
    html: toHtml(body),
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

export function createMailProvider(c: MailConfig, transport: MailTransport = smtpTransport(c)): MessageProvider {
  return {
    name: 'smtp',
    emailInsteadOfSms: c.insteadOfSms,
    async send(msg: OutgoingMessage) {
      if (msg.channel === 'SMS') throw new NotSent('אין עדיין ספק SMS');
      const to = msg.to.trim();
      if (!SINGLE_ADDRESS.test(to)) throw new NotSent('כתובת המייל לא תקינה');
      if (!c.allowAll && !c.allow.includes(to.toLowerCase())) throw new NotSent('הכתובת לא ברשימת הנמענים המותרים (MAIL_ALLOWLIST)');
      await transport.sendMail(mailMessage(c, to, msg.subject, msg.body));
    },
  };
}

/** נקרא בעליית השרת. בלי הגדרות נשארים עם תיבת היוצאות בלבד */
export function setupMail() {
  const c = mailConfig();
  if (!c) {
    setProvider(demoProvider);
    console.log('Mail: not configured (messages stay in the outbox)');
    return;
  }
  setProvider(createMailProvider(c));
  console.log(`Mail: sending through ${c.host}, ${c.allowAll ? 'to every address' : `only to ${c.allow.length} allowed address(es)`}`);
  if (!process.env.PUBLIC_BASE_URL) console.warn('Mail: PUBLIC_BASE_URL is not set, links inside messages will not work');
}
