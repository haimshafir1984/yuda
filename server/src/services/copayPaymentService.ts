/**
 * תשלום השתתפות עצמית בשפ"ח דרך נדרים פלוס, בתוך ה-CRM (לא באתר העמותה).
 *
 * הזרימה:
 *  1. אישור דוח חודשי יוצר קישור אישי `/pay/copay/:token` שנשלח עם דרישת התשלום והתזכורות.
 *  2. דף התשלום (ציבורי) מבקש מהשרת להקים עסקה (CreateTransaction): הסכום נקבע בשרת ונעול.
 *     הדף מציג את האייפרם של נדרים (שיטה 3) עם מזהה העסקה והמפתח בלבד. פרטי כרטיס לא עוברים אצלנו.
 *  3. "שולם" נקבע רק לפי ה-Callback שרת-אל-שרת מנדרים (חתום HMAC), אחרי הצלבה של הסכום והמזהה.
 *     התגובה בדפדפן (TransactionResponse) משמשת רק לחוויית המשתמש.
 *
 * הוכחה שהעדכון אמיתי, לפי מה שמוגדר (מהחזק לחלש):
 *  - NEDARIM_WEBHOOK_SECRET: חתימת HMAC.
 *  - NEDARIM_API_PASSWORD: אימות מול הסטוריית העסקאות של נדרים.
 *  - בלי שניהם: מזהה הניסיון (ref) הוא הסוד. הוא נשלח רק לנדרים (בכתובת ה-CallBack) ולא לדפדפן, ובנוסף
 *    העדכון חייב להגיע מכתובות ה-IP של נדרים, והסכום ומזהה העסקה חייבים להתאים.
 * הגדרות בסביבה (שמות בלבד, הערכים לא בקוד ולא ב-Git): NEDARIM_MOSAD, NEDARIM_API_VALID, NEDARIM_API_PASSWORD, NEDARIM_WEBHOOK_SECRET.
 */
import crypto from 'crypto';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { sendToMember } from '../messaging/messageService';
import { monthLabel, reportDto } from './treatmentService';

const HISTORY_URL = 'https://matara.pro/nedarimplus/Reports/Manage3.aspx';
const CREATE_URL = 'https://matara.pro/nedarimplus/V6/Files/WebServices/DebitIframe.aspx?Action=CreateTransaction';
const MAX_SKEW_SECONDS = 300;
const money = (n: number) => Math.round(n * 100) / 100;
const base = () => (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');

export const nedarimConfig = () => ({
  mosad: (process.env.NEDARIM_MOSAD ?? '').trim(),
  apiValid: (process.env.NEDARIM_API_VALID ?? '').trim(),
  apiPassword: (process.env.NEDARIM_API_PASSWORD ?? '').trim(),
  // כתובות המקור של ה-Callback לפי נדרים (קובץ ציבורי: matara.pro/nedarimplus/webhook-ips.txt). אפשר לעקוף בהגדרה
  allowedIps: (process.env.NEDARIM_ALLOWED_IPS ?? '18.196.146.117,18.194.219.73').split(',').map((s) => s.trim()).filter(Boolean),
  // כמה מפתחות מופרדים בפסיק: בהחלפת מפתח מקבלים את הישן והחדש יחד
  secrets: (process.env.NEDARIM_WEBHOOK_SECRET ?? '').split(',').map((s) => s.trim()).filter(Boolean),
});
export const nedarimEnabled = () => { const c = nedarimConfig(); return !!c.mosad && !!c.apiValid; };

/** מבצע את הבקשה לנדרים. נפרד כדי שהבדיקות יחליפו אותו */
export type CreateTransactionFn = (form: Record<string, string>) => Promise<{ Status?: string; Message?: string; ID?: string | number; Key?: string }>;
const realCreateTransaction: CreateTransactionFn = async (form) => {
  const res = await fetch(CREATE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: new URLSearchParams(form).toString() });
  if (!res.ok) throw new AppError(502, 'PAYMENT_PROVIDER', 'שירות הסליקה לא זמין כרגע. נסו שוב בעוד מספר דקות');
  return res.json();
};
let createTransaction: CreateTransactionFn = realCreateTransaction;
export const setCreateTransactionForTests = (fn: CreateTransactionFn | null) => { createTransaction = fn ?? realCreateTransaction; };

/** שליפת עסקה בודדת מהסטוריית נדרים (LastId = מזהה פחות 1, MaxId = 1). נפרד כדי שהבדיקות יחליפו אותו */
export type HistoryFn = (historyId: number) => Promise<Record<string, unknown>[]>;
const realHistory: HistoryFn = async (historyId) => {
  const cfg = nedarimConfig();
  const form = new URLSearchParams({ Action: 'GetHistoryJson', MosadId: cfg.mosad, ApiPassword: cfg.apiPassword, LastId: String(historyId - 1), MaxId: '1' });
  const res = await fetch(HISTORY_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: form.toString() });
  if (!res.ok) throw new Error('HISTORY_HTTP');
  const json = await res.json();
  if (!Array.isArray(json)) throw new Error('HISTORY_ERROR'); // שגיאה, או חריגה ממגבלת 20 פניות בשעה
  return json;
};
let history: HistoryFn = realHistory;
export const setHistoryForTests = (fn: HistoryFn | null) => { history = fn ?? realHistory; };

// ---------- קישור אישי ----------

/** יוצר קישור תשלום לדוח אם עדיין אין, ומחזיר את הכתובת המלאה */
export async function payLink(reportId: number): Promise<string> {
  const r = await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: reportId }, select: { copayPayToken: true } });
  const token = r.copayPayToken ?? crypto.randomBytes(24).toString('base64url');
  if (!r.copayPayToken) await prisma.treatmentMonthlyReport.update({ where: { id: reportId }, data: { copayPayToken: token } });
  return `${base()}/pay/copay/${token}`;
}

const loadByToken = async (token: string) => {
  const report = await prisma.treatmentMonthlyReport.findUnique({
    where: { copayPayToken: token },
    include: { therapist: true, treatment: { include: { member: true } } },
  });
  if (!report || report.status !== 'APPROVED') throw notFound('הקישור');
  return report;
};

/** נתוני דף התשלום. בכוונה בלי פרטי הטיפול: רק חודש, פגישות וסכום */
export async function publicCopay(token: string) {
  const report = await loadByToken(token);
  const d = reportDto(report);
  return {
    firstName: report.treatment.member.firstName,
    period: monthLabel(d.year, d.month),
    sessions: d.sessionsHeld,
    cancellations: d.paidCancellations,
    perSession: d.copayPerSession,
    amount: d.copayTotal,
    paid: report.copayPaymentStatus === 'PAID',
    available: nedarimEnabled(),
  };
}

// ---------- פתיחת תשלום ----------

export async function startPayment(token: string) {
  const report = await loadByToken(token);
  const d = reportDto(report);
  if (report.copayPaymentStatus === 'PAID') throw new AppError(409, 'ALREADY_PAID', 'התשלום כבר התקבל');
  if (d.copayTotal <= 0) throw new AppError(409, 'NOTHING_TO_PAY', 'אין סכום לתשלום');
  if (!nedarimEnabled()) throw new AppError(503, 'NOT_CONFIGURED', 'התשלום המקוון עדיין לא פעיל');
  const cfg = nedarimConfig();
  const member = report.treatment.member;

  const ref = crypto.randomUUID();
  const payment = await prisma.treatmentCopayPayment.create({ data: { reportId: report.id, ref, amount: d.copayTotal } });
  let result;
  try {
    result = await createTransaction({
      Mosad: cfg.mosad,
      ApiValid: cfg.apiValid,
      PaymentType: 'Ragil',
      Amount: String(d.copayTotal),
      Currency: '1',
      Tashlumim: '1',
      FirstName: member.firstName,
      LastName: member.lastName,
      Phone: (member.phone ?? '').replace(/\D/g, ''),
      Mail: member.email ?? '',
      // בכוונה ניסוח כללי: הקטגוריה נראית בדוחות הסליקה
      Groupe: 'השתתפות עצמית',
      Param2: ref,
      CallBack: `${base()}/api/webhooks/nedarim/${ref}`,
      AjaxId: ref,
    });
  } catch (e) {
    await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { status: 'FAILED', errorMessage: 'הקמת העסקה נכשלה' } });
    throw e;
  }
  if (result.Status !== 'OK' || !result.ID || !result.Key) {
    await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { status: 'FAILED', errorMessage: String(result.Message ?? 'שגיאה').slice(0, 200) } });
    throw new AppError(502, 'PAYMENT_PROVIDER', 'לא ניתן לפתוח את התשלום כרגע. נסו שוב בעוד מספר דקות');
  }
  await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { nedarimId: String(result.ID) } });
  return { transactionId: String(result.ID), key: String(result.Key), amount: d.copayTotal };
}

/** הדף שואל את השרת (לא את נדרים) אם התשלום אושר, ורק אז מציג הצלחה */
export async function paymentStatus(token: string) {
  const report = await loadByToken(token);
  return { paid: report.copayPaymentStatus === 'PAID' };
}

// ---------- Callback מנדרים ----------

export function verifySignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, nowSeconds = Date.now() / 1000): boolean {
  const { secrets } = nedarimConfig();
  const ts = String(headers['x-nedarim-timestamp'] ?? '');
  const sig = String(headers['x-nedarim-signature'] ?? '').replace(/^v1=/, '');
  if (!secrets.length || !ts || !sig || !Number.isFinite(Number(ts))) return false;
  if (Math.abs(nowSeconds - Number(ts)) > MAX_SKEW_SECONDS) return false;
  return secrets.some((secret) => {
    const expected = crypto.createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${ts}.`), rawBody])).digest('hex');
    return expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
  });
}

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

/** מעבד עדכון מנדרים. מחזיר את הסטטוס ל-HTTP ואת התוצאה ליומן */
const normalizeIp = (ip?: string | null) => (ip ?? '').replace(/^::ffff:/, '');

export async function handleCallback(ref: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>, ip?: string | null): Promise<{ http: number; body: Record<string, unknown> }> {
  const cfg = nedarimConfig();
  if (!nedarimEnabled()) return { http: 503, body: { error: 'NOT_CONFIGURED' } };
  const signed = cfg.secrets.length > 0;
  // בלי חתימה ובלי מפתח API המזהה הסודי הוא ההוכחה, והעדכון חייב להגיע מכתובות נדרים
  if (!signed && !cfg.apiPassword && !cfg.allowedIps.includes(normalizeIp(ip))) {
    console.warn('[nedarim] callback rejected: source address is not a Nedarim address');
    return { http: 403, body: { error: 'BAD_SOURCE' } };
  }
  if (signed && !verifySignature(rawBody, headers)) {
    console.warn('[nedarim] callback rejected: bad signature or timestamp');
    return { http: 401, body: { error: 'BAD_SIGNATURE' } };
  }
  let data: Record<string, unknown>;
  try { data = JSON.parse(rawBody.toString('utf8')); } catch { return { http: 400, body: { error: 'BAD_JSON' } }; }

  const payment = await loadPayment({ ref });
  if (!payment) return { http: 200, body: { ok: false, reason: 'UNKNOWN_REF' } }; // 200: אין טעם שינסו שוב
  // Param2 חוזר בעדכון מהאייפרם. אם הגיע ואינו תואם, זה לא העדכון של הניסיון הזה
  if (str(data.Param2) && str(data.Param2) !== ref) return { http: 200, body: { ok: false, reason: 'REF_MISMATCH' } };

  if (str(data.Status) !== 'OK') {
    // ניסיון שנכשל (סירוב וכד'): נרשם, ואפשר לנסות שוב. לא נוגעים בניסיון שכבר שולם
    if (payment.status === 'PENDING') {
      await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { errorMessage: str(data.Message).replace(/<[^>]*>/g, ' ').slice(0, 200) || 'סירוב' } });
    }
    return { http: 200, body: { ok: true, status: 'ERROR_RECORDED' } };
  }

  // מזהה העסקה שהוקמה חייב להתאים
  const sentId = str(data.TransactionId);
  if (payment.nedarimId && sentId && sentId !== payment.nedarimId) return { http: 200, body: { ok: false, reason: 'TRANSACTION_MISMATCH' } };

  if (Math.abs(Number(data.Amount) - payment.amount) > 0.009) {
    await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { status: 'MISMATCH', errorMessage: `סכום לא תואם: התקבל ${str(data.Amount)}, צפוי ${payment.amount}` } });
    console.warn(`[nedarim] amount mismatch for payment ${payment.id}`);
    return { http: 200, body: { ok: false, reason: 'AMOUNT_MISMATCH' } };
  }

  if (payment.status === 'PAID') return { http: 200, body: { ok: true, WEBDocID: payment.id } }; // עדכון כפול של אותה עסקה
  const historyId = str(data.ID);
  if (!signed && cfg.apiPassword) {
    // בלי חתימה: העסקה חייבת להופיע בהסטוריית נדרים עם אותו סכום
    const v = await verifyInHistory(payment, historyId);
    if (v === 'ERROR') {
      await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { status: 'UNVERIFIED', historyId: historyId || null, errorMessage: 'האימות מול נדרים נכשל, ינוסה שוב' } });
      return { http: 200, body: { ok: true, status: 'UNVERIFIED' } };
    }
    if (v === 'REJECTED') {
      await prisma.treatmentCopayPayment.update({ where: { id: payment.id }, data: { status: 'MISMATCH', errorMessage: 'העסקה לא אומתה בהסטוריית נדרים' } });
      console.warn(`[nedarim] history check rejected payment ${payment.id}`);
      return { http: 200, body: { ok: false, reason: 'NOT_VERIFIED' } };
    }
  }
  return settle(payment, data);
}

type PaymentWithReport = NonNullable<Awaited<ReturnType<typeof loadPayment>>>;
const loadPayment = (where: { ref: string } | { id: number }) => prisma.treatmentCopayPayment.findUnique({ where, include: { report: { include: { treatment: { include: { member: true } } } } } });

/** האם העסקה קיימת בהסטוריית נדרים בסכום הנכון, ושלא שויכה כבר לתשלום אחר */
async function verifyInHistory(payment: PaymentWithReport, historyId: string): Promise<'OK' | 'REJECTED' | 'ERROR'> {
  const idNum = Number(historyId);
  if (!Number.isInteger(idNum) || idNum <= 0 || !nedarimConfig().apiPassword) return 'REJECTED';
  const used = await prisma.treatmentCopayPayment.findFirst({ where: { historyId, status: { in: ['PAID', 'DUPLICATE'] }, NOT: { id: payment.id } } });
  if (used) return 'REJECTED';
  let rows: Record<string, unknown>[];
  try { rows = await history(idNum); } catch { return 'ERROR'; }
  const row = rows.find((r) => str(r.TransactionId) === historyId);
  if (!row) return 'REJECTED';
  if (!str(row.Confirmation)) return 'REJECTED'; // בלי מספר אישור: עסקה זמנית
  if (Math.abs(Number(row.Amount) - payment.amount) > 0.009) return 'REJECTED';
  const phone = str(row.Phone).replace(/\D/g, '');
  const sent = (payment.report.treatment.member.phone ?? '').replace(/\D/g, '');
  if (phone && sent && phone.slice(-9) !== sent.slice(-9)) return 'REJECTED';
  return 'OK';
}

/** עסקאות שהאימות מול נדרים נכשל להן (תקלה או מגבלת פניות): מנסים שוב. נקרא מהמתזמן */
export async function retryUnverified(): Promise<number> {
  let done = 0;
  const waiting = await prisma.treatmentCopayPayment.findMany({ where: { status: 'UNVERIFIED' }, take: 10, orderBy: { id: 'asc' } });
  for (const w of waiting) {
    const payment = await loadPayment({ id: w.id });
    if (!payment || !payment.historyId) continue;
    const v = await verifyInHistory(payment, payment.historyId);
    if (v === 'ERROR') break; // כנראה מגבלת פניות: לא ממשיכים
    if (v === 'REJECTED') { await prisma.treatmentCopayPayment.update({ where: { id: w.id }, data: { status: 'MISMATCH', errorMessage: 'העסקה לא אומתה בהסטוריית נדרים' } }); continue; }
    await settle(payment, { ID: payment.historyId, Confirmation: payment.confirmation, LastNum: payment.lastNum });
    done += 1;
  }
  return done;
}

/** רושם תשלום מאומת: הדוח עובר ל"שולם" פעם אחת */
async function settle(payment: PaymentWithReport, data: Record<string, unknown>): Promise<{ http: number; body: Record<string, unknown> }> {
  const alreadyPaid = payment.report.copayPaymentStatus === 'PAID';
  const now = new Date();
  await prisma.treatmentCopayPayment.update({
    where: { id: payment.id },
    data: { status: alreadyPaid ? 'DUPLICATE' : 'PAID', paidAt: now, historyId: str(data.ID) || null, confirmation: str(data.Confirmation) || null, lastNum: str(data.LastNum) || null, errorMessage: alreadyPaid ? 'הדוח כבר סומן כשולם: ייתכן חיוב כפול, לבדוק זיכוי' : null },
  });
  if (!alreadyPaid) {
    await prisma.treatmentMonthlyReport.update({ where: { id: payment.reportId }, data: { copayPaymentStatus: 'PAID', copayPaidAt: now } });
    await prisma.treatmentEvent.create({
      data: { treatmentId: payment.report.treatmentId, type: 'NOTE', description: `התקבל תשלום השתתפות עצמית (${money(payment.amount)} ש"ח)`, date: now, performedBy: 'נדרים פלוס' },
    }).catch(() => undefined);
    try {
      await sendToMember({ memberId: payment.report.treatment.memberId, templateKey: 'treatment.copay.paid', vars: { חודש: monthLabel(payment.report.year, payment.report.month), סכום: money(payment.amount) }, related: { type: 'TREATMENT', id: payment.report.treatmentId } });
    } catch { /* הכשל נראה בתיבת היוצאות */ }
  }
  return { http: 200, body: { ok: true, WEBDocID: payment.id } };
}
