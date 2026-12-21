import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { backgroundTick } from '../src/messaging/scheduler';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { publicSubmit } from '../src/services/therapistReportService';
import { submitFeedback } from '../src/services/treatmentFeedbackService';
import { resetDb } from './helpers';

/**
 * הדמיית התהליך החודשי של שפ"ח: מטפל, שני מטופלים ועו"סית, יום אחרי יום, עם שעון מדומה.
 * מטופלת א' מתנהלת כמצופה. מטופל ב' לא משלם ולא ממלא משוב.
 * ההרצה מדפיסה ציר זמן של כל ההודעות והאירועים: `npx vitest run tests/treatmentMonthSimulation.test.ts`
 * (בנוסף לאימותים, כדי שהשינוי באוטומציות לא ישבור את התהליך בלי שנשים לב).
 */
const app = createApp();
const api = () => request(app);
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0, 0);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const timeline: string[] = [];
let lastOutbox = 0;
let lastEvent = 0;
const names = new Map<number, string>();

async function collect(day: Date) {
  const mail = await prisma.outboxMessage.findMany({ where: { id: { gt: lastOutbox } }, orderBy: { id: 'asc' } });
  for (const m of mail) {
    lastOutbox = m.id;
    const to = m.memberId ? names.get(m.memberId) ?? `חבר ${m.memberId}` : m.toAddress ?? 'מטפל';
    timeline.push(`${iso(day)}  הודעה  ${m.templateKey ?? ''}  אל: ${to}`);
  }
  const events = await prisma.treatmentEvent.findMany({ where: { id: { gt: lastEvent } }, orderBy: { id: 'asc' } });
  for (const e of events) {
    lastEvent = e.id;
    timeline.push(`${iso(day)}  כרטיס ${e.treatmentId}  ${e.type}: ${e.description}`);
  }
}

describe('הדמיית התהליך החודשי בשפ"ח', () => {
  beforeAll(async () => {
    await resetDb();
    await ensureDefaultTemplates();
    setProvider(demoProvider);
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterAll(() => vi.useRealTimers());

  it('חודש שלם: בקשת דוח, דוח, אישור, דרישת תשלום, תזכורות, משוב והשהיה', async () => {
    vi.setSystemTime(at(2027, 3, 2));
    const th = (await api().post('/api/therapists').send({ fullName: 'מטפלת לדוגמה', type: 'PRIVATE', pricePerSession: 300, email: 'sim-therapist@example.com' })).body;
    const make = async (firstName: string) => {
      const m = (await api().post('/api/members').send({ firstName, lastName: 'הדמיה', phone: `050-77${String(Math.floor(Math.random() * 90000) + 10000)}` })).body;
      names.set(m.id, `${firstName} הדמיה`);
      const t = (await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 40, copayPerSession: 50, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
      if (t.status === 'PENDING_CONTRACT') await api().post(`/api/treatments/${t.id}/sign-demo`);
      return { memberId: m.id as number, id: t.id as number };
    };
    const a = await make('אסתר');
    const b = await make('בני');
    for (const kind of ['START', 'MID', 'END']) await api().put(`/api/treatment-feedback-templates/${kind}`).send({ questions: [{ text: 'איך הטיפול?', type: 'RATING', required: true }] });
    await collect(at(2027, 3, 2));

    for (let day = at(2027, 4, 1); day <= at(2027, 6, 10); day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 9)) {
      vi.setSystemTime(day);
      const key = iso(day);
      if (key === '2027-04-03') {
        // המטפלת ממלאת את הדוח בקישור שקיבלה
        const req = await prisma.therapistReportRequest.findFirstOrThrow({ orderBy: { id: 'desc' } });
        await publicSubmit(req.token, { rows: [{ treatmentId: a.id, sessionsHeld: 5, paidCancellations: 0 }, { treatmentId: b.id, sessionsHeld: 5, paidCancellations: 1, notes: 'המטופל מאחר הרבה' }] });
        timeline.push(`${key}  פעולה  המטפלת שלחה דוח חודשי (5 פגישות לכל מטופל)`);
      }
      if (key === '2027-04-04') {
        // העו"סית בודקת ומאשרת
        for (const r of await prisma.treatmentMonthlyReport.findMany({ where: { status: 'PENDING' } })) await api().post(`/api/treatment-reports/${r.id}/approve`).expect(200);
        timeline.push(`${key}  פעולה  העו"סית אישרה את הדוחות`);
      }
      if (key === '2027-04-06') {
        // מטופלת א' משלמת וממלאת משוב התחלה
        const rep = await prisma.treatmentMonthlyReport.findFirstOrThrow({ where: { treatmentId: a.id } });
        await api().patch(`/api/treatment-reports/${rep.id}/payment`).send({ copayPaymentStatus: 'PAID' }).expect(200);
        const fb = await prisma.treatmentFeedback.findFirstOrThrow({ where: { treatmentId: a.id, kind: 'START' } });
        await submitFeedback(fb.token, [4]);
        timeline.push(`${key}  פעולה  אסתר שילמה השתתפות עצמית ומילאה משוב התחלה`);
      }
      await backgroundTick(day);
      await collect(day);
    }

    const kinds = (templateKey: string, memberId?: number) => prisma.outboxMessage.count({ where: { templateKey, ...(memberId ? { memberId } : {}) } });
    // מטפלת: בקשת דוח אחת לחודש
    expect(await kinds('therapist.report.request')).toBeGreaterThanOrEqual(1);
    // אחרי אישור: דרישת תשלום לשני המטופלים, ואישור קבלה למטפלת
    expect(await kinds('treatment.copay.demand', a.memberId)).toBe(1);
    expect(await kinds('treatment.copay.demand', b.memberId)).toBe(1);
    expect(await kinds('therapist.payment.received')).toBe(2);
    // אסתר שילמה ומילאה: אין אצלה תזכורות. בני מקבל תזכורות כל 5 ימים
    expect(await kinds('treatment.copay.reminder', a.memberId)).toBe(0);
    expect(await kinds('treatment.feedback.reminder', a.memberId)).toBe(0);
    expect(await kinds('treatment.copay.reminder', b.memberId)).toBeGreaterThanOrEqual(5);
    expect(await kinds('treatment.feedback.reminder', b.memberId)).toBeGreaterThanOrEqual(5);
    // בני לא מילא משוב 30 יום: השהיה אוטומטית. אסתר נשארת פעילה
    expect((await api().get(`/api/treatments/${b.id}`)).body.status).toBe('PAUSED');
    expect((await api().get(`/api/treatments/${a.id}`)).body.status).toBe('ACTIVE');
    expect((await prisma.treatmentEvent.count({ where: { treatmentId: b.id, type: 'EXCEPTION' } }))).toBeGreaterThanOrEqual(2);

    // ציר הזמן המלא להדפסה
    console.log(`\nציר זמן, התהליך החודשי בשפ"ח (שעון מדומה)\n${timeline.join('\n')}\n`);
  });
});
