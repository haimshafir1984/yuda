import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { DEMO_OTP } from '../src/routes/me';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

const mkMember = async () => {
  seq += 1;
  return (await api().post('/api/members').send({ firstName: 'תמר', lastName: `שפח${seq}`, phone: `050-61000${String(seq).padStart(2, '0')}` })).body as { id: number; phone: string };
};
const intakeBody = (memberId: number, over: Record<string, unknown> = {}) => ({ memberId, socialWorker: 'אורית לביא', date: '2027-01-05', format: 'FACE', ...over });

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
});

describe('אינטייק: טיוטה ונעילה', () => {
  it('טיוטה נשארת פתוחה לעריכה; שמירה רגילה סוגרת ומעבירה ל"ממתין"; אחריה העריכה נחסמת', async () => {
    const m = await mkMember();
    const draft = await api().post('/api/treatment-intakes').send({ ...intakeBody(m.id), draft: true });
    expect(draft.body.status).toBe('DRAFT');
    // אי אפשר לפתוח שפ"ח מטיוטה ואי אפשר לסמן "לא אושר"
    expect((await api().post(`/api/treatment-intakes/${draft.body.id}/status`).send({ status: 'NOT_APPROVED' })).body.error.code).toBe('INTAKE_DRAFT');
    const again = await api().put(`/api/treatment-intakes/${draft.body.id}`).send({ ...intakeBody(m.id), draft: true, referralReason: 'עדיין ממלאים', hmo: 'מכבי' });
    expect(again.body).toMatchObject({ status: 'DRAFT', referralReason: 'עדיין ממלאים', hmo: 'מכבי' });
    const saved = await api().put(`/api/treatment-intakes/${draft.body.id}`).send({ ...intakeBody(m.id), referralReason: 'סופי' });
    expect(saved.body).toMatchObject({ status: 'PENDING', referralReason: 'סופי' });
    const locked = await api().put(`/api/treatment-intakes/${draft.body.id}`).send({ ...intakeBody(m.id), referralReason: 'שינוי אחרי נעילה' });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('INTAKE_LOCKED');
    // כתב ויתור ועדכון סטטוס עדיין אפשריים אחרי הנעילה
    expect((await api().post(`/api/treatment-intakes/${draft.body.id}/status`).send({ status: 'NOT_APPROVED' })).status).toBe(200);
  });

  it('טיוטה לא מחוברת לכרטיס שפ"ח; רשימת הקופות כוללת "לא חבר בשום קופה"; ופרטי הילדים מגיעים מכרטיס החבר', async () => {
    const m = await mkMember();
    const draft = await api().post('/api/treatment-intakes').send({ ...intakeBody(m.id), draft: true });
    const t = await api().post('/api/treatments').send({ memberId: m.id, intakeId: draft.body.id, approvedSessions: 10, copayPerSession: 0, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE' });
    expect(t.body.error?.code).toBe('INTAKE_NOT_AVAILABLE');
    const view = await api().get(`/api/treatment-intakes/${draft.body.id}`);
    expect(view.body.meta.hmoOptions).toContain('לא חבר/ה בשום קופה');
    expect(view.body.meta.statuses.DRAFT).toBe('טיוטה');
    expect(view.body.intake.member).toHaveProperty('childrenCount');
  });
});

describe('"הטיפול שלי" בדף החצר שלי', () => {
  const open = (phone: string, code = DEMO_OTP) => api().post('/api/me/treatment').send({ phone, code });

  it('דורש קוד חד-פעמי, ומציג רק את הטיפול של המטופל עם הנתונים לפי האפיון', async () => {
    const m = await mkMember();
    const other = await mkMember();
    const th = (await api().post('/api/therapists').send({ fullName: 'מטפל לדוגמה', type: 'PRIVATE', pricePerSession: 300, phone: '050-1112233' })).body;
    const t = (await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 20, copayPerSession: 40, socialWorker: 'רונית כץ', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
    await api().post(`/api/treatments/${t.id}/sign-demo`);
    const r = (await api().post(`/api/treatments/${t.id}/reports`).send({ therapistId: th.id, year: 2027, month: 2, sessionsHeld: 4, paidCancellations: 1, notes: 'הערה פנימית של המטפל' })).body;
    await api().post(`/api/treatment-reports/${r.id}/approve`).expect(200);
    await api().patch(`/api/treatment-reports/${r.id}/payment`).send({ copayPaymentStatus: 'PAID' }).expect(200);

    expect((await open(m.phone, 'x')).status).toBe(403);
    const res = await open(m.phone);
    expect(res.status).toBe(200);
    expect(res.body.treatments).toHaveLength(1);
    const mine = res.body.treatments[0];
    expect(mine).toMatchObject({ socialWorker: 'רונית כץ', approvedSessions: 20, heldSessions: 4, remainingSessions: 16, statusLabel: 'פעיל' });
    expect(mine.therapist).toEqual({ name: 'מטפל לדוגמה', phone: '050-1112233' });
    expect(mine.months).toEqual([{ label: expect.stringContaining('2027'), sessionsHeld: 4, therapistName: 'מטפל לדוגמה' }]);
    expect(mine.copay).toMatchObject({ perSession: 40, totalPaid: 200 });
    expect(mine.copay.payments).toEqual([{ label: expect.any(String), amount: 200, paid: true }]);
    // לא נחשפים: תעריף המטפל, הערת המטפל, מזהי חבר
    expect(JSON.stringify(res.body)).not.toContain('הערה פנימית');
    expect(JSON.stringify(res.body)).not.toContain('300');
    // מי שאין לו טיפול מקבל רשימה ריקה
    expect((await open(other.phone)).body.treatments).toEqual([]);
    // בדף הרגיל לא נחשף שיש טיפול
    expect(JSON.stringify((await api().post('/api/me/lookup').send({ phone: m.phone })).body)).not.toContain('treatment');
    expect(await prisma.psychologicalTreatment.count({ where: { memberId: other.id } })).toBe(0);
  });
});

describe('הסכם הטיפול', () => {
  it('מחזיר תאריך התחלת הטיפול', async () => {
    const m = await mkMember();
    const th = (await api().post('/api/therapists').send({ fullName: 'מטפל חוזה', type: 'PRIVATE', pricePerSession: 300 })).body;
    const t = (await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 10, copayPerSession: 40, socialWorker: 'רונית כץ', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
    const doc = await api().get(`/api/treatments/${t.id}/contract`);
    expect(doc.body.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
