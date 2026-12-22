import crypto from 'crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { retryUnverified, setCreateTransactionForTests, setHistoryForTests } from '../src/services/copayPaymentService';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
const SECRET = 'whsec_' + 'a'.repeat(64);
let seq = 0;
let created: Record<string, string>[] = [];

/** דוח מאושר עם השתתפות עצמית: (4 פגישות + 1 ביטול) × 50 = 250 */
async function approvedReport() {
  seq += 1;
  const m = (await api().post('/api/members').send({ firstName: 'נועם', lastName: `תשלום${seq}`, phone: `050-50000${String(seq).padStart(2, '0')}` })).body;
  const th = (await api().post('/api/therapists').send({ fullName: `מטפלת ${seq}`, type: 'PRIVATE', pricePerSession: 300, email: `p${seq}@example.com` })).body;
  const t = (await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 40, copayPerSession: 50, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
  if (t.status === 'PENDING_CONTRACT') await api().post(`/api/treatments/${t.id}/sign-demo`);
  const r = await api().post(`/api/treatments/${t.id}/reports`).send({ therapistId: th.id, year: 2020, month: 3, sessionsHeld: 4, paidCancellations: 1 });
  const done = await api().post(`/api/treatment-reports/${r.body.id}/approve`).expect(200);
  return done.body.report.id as number;
}

const sign = (raw: string, ts = String(Math.floor(Date.now() / 1000)), secret = SECRET) =>
  ({ 'x-nedarim-timestamp': ts, 'x-nedarim-signature': 'v1=' + crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex'), 'content-type': 'application/json' });
const callback = (ref: string, body: object, headers?: Record<string, string>) => {
  const raw = JSON.stringify(body);
  return api().post(`/api/webhooks/nedarim/${ref}`).set(headers ?? sign(raw)).send(raw);
};

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
  process.env.NEDARIM_MOSAD = '1234567';
  process.env.NEDARIM_API_VALID = 'valid-test';
  process.env.NEDARIM_WEBHOOK_SECRET = SECRET;
  process.env.PUBLIC_BASE_URL = 'https://crm.example.org';
  created = [];
  setCreateTransactionForTests(async (form) => { created.push(form); return { Status: 'OK', ID: '777', Key: 'k3yk3yk3' }; });
});
afterEach(() => {
  setCreateTransactionForTests(null);
  setHistoryForTests(null);
  for (const k of ['NEDARIM_ALLOWED_IPS', 'NEDARIM_API_PASSWORD', 'NEDARIM_MOSAD', 'NEDARIM_API_VALID', 'NEDARIM_WEBHOOK_SECRET']) delete process.env[k];
});

const tokenOf = async (reportId: number) => (await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: reportId } })).copayPayToken!;

describe('תשלום השתתפות עצמית בנדרים פלוס', () => {
  it('דרישת התשלום כוללת קישור אישי, והדף מציג חודש, פגישות וסכום בלי פרטי הטיפול', async () => {
    const id = await approvedReport();
    const token = await tokenOf(id);
    const demand = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'treatment.copay.demand' } });
    expect(demand.body).toContain(`https://crm.example.org/pay/copay/${token}`);
    const page = (await api().get(`/api/public/treatment-copay/${token}`).expect(200)).body;
    expect(page).toMatchObject({ amount: 250, sessions: 4, cancellations: 1, paid: false, available: true });
    expect(JSON.stringify(page)).not.toContain('אורית');
    await api().get('/api/public/treatment-copay/not-a-token').expect(404);
  });

  it('בלי הגדרות סליקה: אין קישור בהודעה ופתיחת תשלום נחסמת', async () => {
    delete process.env.NEDARIM_MOSAD;
    const id = await approvedReport();
    const demand = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'treatment.copay.demand' } });
    expect(demand.body).not.toContain('/pay/copay/');
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } })).copayPayToken).toBeNull();
  });

  it('פתיחת תשלום: הסכום נקבע בשרת, בלי פרטי טיפול בקטגוריה, והמפתח מוחזר לדף', async () => {
    const token = await tokenOf(await approvedReport());
    const res = await api().post(`/api/public/treatment-copay/${token}/start`).send({ amount: 1 }).expect(201);
    expect(res.body).toEqual({ transactionId: '777', key: 'k3yk3yk3', amount: 250 });
    const f = created[0];
    expect(f).toMatchObject({ Mosad: '1234567', ApiValid: 'valid-test', Amount: '250', Tashlumim: '1', Groupe: 'השתתפות עצמית' });
    expect(f.CallBack).toBe(`https://crm.example.org/api/webhooks/nedarim/${f.Param2}`);
    expect(JSON.stringify(f)).not.toContain('שפ"ח');
  });

  it('Callback חתום ותקין מסמן "שולם" פעם אחת, ושולח אישור', async () => {
    const id = await approvedReport();
    const token = await tokenOf(id);
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
    const ref = created[0].Param2;
    expect((await api().get(`/api/public/treatment-copay/${token}/status`)).body.paid).toBe(false);
    const body = { Status: 'OK', Amount: '250', TransactionId: '777', ID: '9001', Confirmation: '0012345', LastNum: '4242', Param2: ref };
    const ok = await callback(ref, body).expect(200);
    expect(ok.body.ok).toBe(true);
    const report = await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } });
    expect(report.copayPaymentStatus).toBe('PAID');
    expect(report.copayPaidAt).not.toBeNull();
    expect((await api().get(`/api/public/treatment-copay/${token}/status`)).body.paid).toBe(true);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'treatment.copay.paid' } })).toBe(1);
    // עדכון כפול של אותה עסקה: בלי הודעה נוספת
    await callback(ref, body).expect(200);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'treatment.copay.paid' } })).toBe(1);
    // אי אפשר לפתוח תשלום נוסף
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(409);
  });

  it('חתימה שגויה, חותמת זמן ישנה או בלי מפתח בשרת: לא מסמנים', async () => {
    const id = await approvedReport();
    const token = await tokenOf(id);
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
    const ref = created[0].Param2;
    const body = { Status: 'OK', Amount: '250', TransactionId: '777', Param2: ref };
    const raw = JSON.stringify(body);
    await callback(ref, body, sign(raw, undefined, 'whsec_' + 'b'.repeat(64))).expect(401);
    await callback(ref, body, sign(raw, String(Math.floor(Date.now() / 1000) - 3600))).expect(401);
    await api().post(`/api/webhooks/nedarim/${ref}`).set('content-type', 'application/json').send(raw).expect(401);
    delete process.env.NEDARIM_WEBHOOK_SECRET;
    await callback(ref, body, sign(raw)).expect(403);
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } })).copayPaymentStatus).toBe('PENDING');
  });

  it('סכום או מזהה עסקה שלא תואמים: לא מסמנים; סירוב נרשם ואפשר לנסות שוב', async () => {
    const id = await approvedReport();
    const token = await tokenOf(id);
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
    const ref = created[0].Param2;
    await callback(ref, { Status: 'Error', Message: 'סירוב<br/>כרטיס', Param2: ref }).expect(200);
    expect((await prisma.treatmentCopayPayment.findUniqueOrThrow({ where: { ref } })).errorMessage).toBe('סירוב כרטיס');
    await callback(ref, { Status: 'OK', Amount: '1', TransactionId: '777', Param2: ref }).expect(200);
    expect((await prisma.treatmentCopayPayment.findUniqueOrThrow({ where: { ref } })).status).toBe('MISMATCH');
    await callback(ref, { Status: 'OK', Amount: '250', TransactionId: '999', Param2: ref });
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } })).copayPaymentStatus).toBe('PENDING');
    await callback('00000000-0000-0000-0000-000000000000', { Status: 'OK', Amount: '250' }).expect(200);
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
  });

  it('תשלום אחרי שהדוח כבר סומן ידנית כשולם: נרשם ככפול ולא נשלחת הודעה', async () => {
    const id = await approvedReport();
    const token = await tokenOf(id);
    await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
    const ref = created[0].Param2;
    await api().patch(`/api/treatment-reports/${id}/payment`).send({ copayPaymentStatus: 'PAID' }).expect(200);
    await callback(ref, { Status: 'OK', Amount: '250', TransactionId: '777', Param2: ref }).expect(200);
    expect((await prisma.treatmentCopayPayment.findUniqueOrThrow({ where: { ref } })).status).toBe('DUPLICATE');
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'treatment.copay.paid' } })).toBe(0);
  });

  describe('בלי מפתח חתימה: אימות מול הסטוריית נדרים עם מפתח ה-API', () => {
    const setup = async () => {
      delete process.env.NEDARIM_WEBHOOK_SECRET;
      process.env.NEDARIM_API_PASSWORD = 'npk_test';
      const id = await approvedReport();
      const token = await tokenOf(id);
      await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
      const ref = created[0].Param2;
      return { id, ref, body: { Status: 'OK', Amount: '250', TransactionId: '777', ID: '9001', Confirmation: '0012345', Param2: ref } };
    };
    const row = (over: Record<string, unknown> = {}) => ({ TransactionId: '9001', Amount: '250', Confirmation: '0012345', ...over });
    const post = (ref: string, body: object) => api().post(`/api/webhooks/nedarim/${ref}`).set('content-type', 'application/json').send(JSON.stringify(body));
    const paid = async (id: number) => (await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } })).copayPaymentStatus;

    it('עסקה שקיימת בהסטוריה בסכום הנכון מסמנת שולם', async () => {
      const { id, ref, body } = await setup();
      setHistoryForTests(async () => [row()]);
      await post(ref, body).expect(200);
      expect(await paid(id)).toBe('PAID');
    });

    it('עדכון מזויף: העסקה לא בהסטוריה, סכום שונה או בלי מספר אישור - לא מסמן', async () => {
      const { id, ref, body } = await setup();
      for (const rows of [[], [row({ Amount: '10' })], [row({ Confirmation: '' })], [row({ Phone: '0529999999' })]]) {
        setHistoryForTests(async () => rows);
        await post(ref, body).expect(200);
        expect(await paid(id)).toBe('PENDING');
      }
    });

    it('נדרים לא זמינים או מגבלת פניות: ממתין לאימות, ומסומן שולם בניסיון חוזר', async () => {
      const { id, ref, body } = await setup();
      setHistoryForTests(async () => { throw new Error('HISTORY_ERROR'); });
      await post(ref, body).expect(200);
      expect(await paid(id)).toBe('PENDING');
      expect((await prisma.treatmentCopayPayment.findUniqueOrThrow({ where: { ref } })).status).toBe('UNVERIFIED');
      setHistoryForTests(async () => [row()]);
      expect(await retryUnverified()).toBe(1);
      expect(await paid(id)).toBe('PAID');
    });

    it('אותה עסקה בנדרים לא משמשת לשני תשלומים', async () => {
      const first = await setup();
      setHistoryForTests(async () => [row()]);
      await post(first.ref, first.body).expect(200);
      const second = await setup();
      await post(second.ref, second.body).expect(200);
      expect(await paid(second.id)).toBe('PENDING');
    });

    it('בלי חתימה ובלי מפתח API: נדחה', async () => {
      const { ref, body } = await setup();
      delete process.env.NEDARIM_ALLOWED_IPS;
      delete process.env.NEDARIM_API_PASSWORD;
      await post(ref, body).expect(403);
    });
  });

  describe('בלי חתימה ובלי מפתח API: מזהה סודי, סכום וכתובת מקור', () => {
    const setup = async () => {
      delete process.env.NEDARIM_WEBHOOK_SECRET;
      const id = await approvedReport();
      const token = await tokenOf(id);
      await api().post(`/api/public/treatment-copay/${token}/start`).expect(201);
      const ref = created[0].Param2;
      return { id, ref, body: { Status: 'OK', Amount: '250', TransactionId: '777', ID: '9001', Confirmation: '0012345', Param2: ref } };
    };
    const post = (ref: string, body: object, ip?: string) => {
      const r = api().post(`/api/webhooks/nedarim/${ref}`).set('content-type', 'application/json');
      return (ip ? r.set('X-Forwarded-For', ip) : r).send(JSON.stringify(body));
    };
    const paid = async (id: number) => (await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id } })).copayPaymentStatus;

    it('מכתובת של נדרים, בסכום ובמזהה הנכונים: מסומן שולם', async () => {
      process.env.NEDARIM_ALLOWED_IPS = '127.0.0.1,::1';
      const { id, ref, body } = await setup();
      await post(ref, body).expect(200);
      expect(await paid(id)).toBe('PAID');
    });

    it('מכתובת אחרת: נדחה ולא מסומן', async () => {
      process.env.NEDARIM_ALLOWED_IPS = '18.196.146.117';
      const { id, ref, body } = await setup();
      await post(ref, body).expect(403);
      expect(await paid(id)).toBe('PENDING');
    });

    it('מזהה לא מוכר או סכום שונה: לא מסומן', async () => {
      process.env.NEDARIM_ALLOWED_IPS = '127.0.0.1,::1';
      const { id, ref, body } = await setup();
      await post('11111111-1111-1111-1111-111111111111', body).expect(200);
      await post(ref, { ...body, Amount: '5' }).expect(200);
      expect(await paid(id)).toBe('PENDING');
    });

    it('בלי הגדרות סליקה בכלל: נדחה', async () => {
      const { ref, body } = await setup();
      delete process.env.NEDARIM_MOSAD;
      await post(ref, body).expect(503);
    });
  });
});
