import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { automationTick, netPlus30 } from '../src/services/treatmentAutomation';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

/** "עוד N ימים" בסוף היום, כדי שתמיד יעברו ימים מלאים בלי תלות בשעת ההרצה */
const later = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 0, 0);
  return d;
};
const sent = (templateKey: string) => prisma.outboxMessage.count({ where: { templateKey } });

const mk = async (approvedSessions = 40, over: Record<string, unknown> = {}) => {
  seq += 1;
  const m = (await api().post('/api/members').send({ firstName: 'נועם', lastName: `אוטומציה${seq}`, phone: `050-40000${String(seq).padStart(2, '0')}` })).body;
  const th = (await api().post('/api/therapists').send({ fullName: `מטפלת ${seq}`, type: 'PRIVATE', pricePerSession: 300, email: `a${seq}@example.com` })).body;
  const t = await api().post('/api/treatments').send({ memberId: m.id, approvedSessions, copayPerSession: 50, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id, ...over });
  expect(t.status).toBe(201);
  if (t.body.status === 'PENDING_CONTRACT') await api().post(`/api/treatments/${t.body.id}/sign-demo`);
  return { id: t.body.id as number, therapistId: th.id as number };
};
let month = 0;
const report = async (t: { id: number; therapistId: number }, sessionsHeld: number, paidCancellations = 0) => {
  month += 1;
  const r = await api().post(`/api/treatments/${t.id}/reports`).send({ therapistId: t.therapistId, year: 2020 + Math.floor(month / 12), month: (month % 12) + 1, sessionsHeld, paidCancellations });
  expect(r.status).toBe(201);
  const done = await api().post(`/api/treatment-reports/${r.body.id}/approve`);
  expect(done.status).toBe(200);
  return done.body.report as { id: number; therapistPaymentStatus: string };
};
const defineFeedback = async (...kinds: string[]) => {
  for (const kind of kinds) await api().put(`/api/treatment-feedback-templates/${kind}`).send({ questions: [{ text: 'איך הטיפול?', type: 'RATING', required: true }, { text: 'הערות', type: 'LONG', required: false }] });
};
const status = async (id: number) => (await api().get(`/api/treatments/${id}`)).body.status as string;

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
});

describe('תשלומים', () => {
  it('אישור דוח: להנהלת חשבונות, אישור למטפל ודרישת השתתפות עצמית; "שולם" רק אחרי שוטף + 30', async () => {
    const t = await mk();
    const r = await report(t, 4, 1);
    expect(r.therapistPaymentStatus).toBe('ACCOUNTING');
    expect(await sent('therapist.payment.received')).toBe(1);
    const demand = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'treatment.copay.demand' } });
    expect(demand.body).toContain('250');
    const row = await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: r.id } });
    const due = new Date(`${netPlus30(row.accountingAt!)}T10:00:00`);
    const dayBefore = new Date(due.getTime() - 86_400_000);
    await automationTick(dayBefore);
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: r.id } })).therapistPaymentStatus).toBe('ACCOUNTING');
    await automationTick(due);
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: r.id } })).therapistPaymentStatus).toBe('PAID');
  });

  it('שוטף + 30 נספר מסוף החודש', () => {
    expect(netPlus30(new Date(2026, 0, 3))).toBe('2026-03-02');
    expect(netPlus30(new Date(2026, 10, 30))).toBe('2026-12-30');
  });

  it('תזכורת כל 5 ימים; אחרי 30 יום חריגה ומשימה, בלי השהיה; אחרי תשלום התזכורות נעצרות', async () => {
    const t = await mk();
    const r = await report(t, 4);
    await automationTick(later(4));
    expect(await sent('treatment.copay.reminder')).toBe(0);
    await automationTick(later(5));
    await automationTick(later(5));
    expect(await sent('treatment.copay.reminder')).toBe(1);
    await automationTick(later(31));
    await automationTick(later(31));
    expect(await prisma.treatmentEvent.count({ where: { treatmentId: t.id, exceptionKind: 'LATE_PAYMENT' } })).toBe(1);
    expect(await status(t.id)).toBe('ACTIVE');
    await api().patch(`/api/treatment-reports/${r.id}/payment`).send({ copayPaymentStatus: 'PAID' });
    const before = await sent('treatment.copay.reminder');
    await automationTick(later(60));
    expect(await sent('treatment.copay.reminder')).toBe(before);
  });

  it('דוח שאושר לפני האוטומציות (בלי חותמת) לא מייצר תזכורות או שינוי סטטוס', async () => {
    const t = await mk();
    await prisma.treatmentMonthlyReport.create({ data: { treatmentId: t.id, therapistId: t.therapistId, year: 2019, month: 1, sessionsHeld: 4, ratePerSession: 300, copayPerSession: 50, status: 'APPROVED', approvedAt: new Date(2019, 1, 1), therapistPaymentStatus: 'ACCOUNTING' } });
    await automationTick(later(90));
    expect(await sent('treatment.copay.reminder')).toBe(0);
    expect((await prisma.treatmentMonthlyReport.findFirstOrThrow()).therapistPaymentStatus).toBe('ACCOUNTING');
  });
});

describe('הודעות על מצב הטיפול', () => {
  it('"נשארו 10 פגישות" פעם אחת, והודעות סיום והשהיה למטופל ולמטפל', async () => {
    const t = await mk(20);
    await report(t, 8);
    expect(await sent('treatment.tenleft.member')).toBe(0);
    await report(t, 3);
    await report(t, 3);
    expect(await sent('treatment.tenleft.member')).toBe(1);
    expect(await sent('treatment.tenleft.therapist')).toBe(1);
    await api().post(`/api/treatments/${t.id}/pause`).send({ reason: 'OTHER_VIOLATION' });
    expect([await sent('treatment.paused.member'), await sent('treatment.paused.therapist')]).toEqual([1, 1]);
    await api().post(`/api/treatments/${t.id}/finish`).send({ reason: 'GOAL' });
    expect([await sent('treatment.finished.member'), await sent('treatment.finished.therapist')]).toEqual([1, 1]);
  });
});

describe('משובים', () => {
  it('בלי שאלות לא נשלח; אחרי 5 פגישות נשלח משוב התחלה, עונים בקישור פעם אחת', async () => {
    const t = await mk();
    await report(t, 6);
    expect(await prisma.treatmentFeedback.count()).toBe(0);
    await defineFeedback('START');
    await report(t, 1);
    const f = await prisma.treatmentFeedback.findFirstOrThrow();
    expect(f.kind).toBe('START');
    expect((await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'treatment.feedback.request' } })).body).toContain(`/treatment-feedback/${f.token}`);
    const url = `/api/public/treatment-feedback/${f.token}`;
    expect((await api().get(url)).body).toMatchObject({ title: 'משוב התחלה', submitted: false });
    expect((await api().post(url).send({ answers: [null, 'x'] })).status).toBe(400);
    expect((await api().post(url).send({ answers: ['טוב', null] })).status).toBe(400); // דירוג חייב להיות מספר
    expect((await api().post(url).send({ answers: [4, 'מצוין'] })).status).toBe(201);
    expect((await api().post(url).send({ answers: [1, ''] })).body.error.code).toBe('ALREADY_SUBMITTED');
    const card = (await api().get(`/api/treatments/${t.id}/feedbacks`)).body;
    expect(card.items[0].answers[0]).toEqual({ question: 'איך הטיפול?', answer: 4 });
    expect(card.withoutQuestions).toEqual(['משוב אמצע', 'משוב סיום']);
    await automationTick(later(40));
    expect(await status(t.id)).toBe('ACTIVE'); // מי שענה לא מושהה
  });

  it('משוב התחלה שלא מולא: תזכורות כל 5 ימים, ואחרי 30 יום השהיה עם הודעות', async () => {
    await defineFeedback('START');
    const t = await mk();
    await report(t, 5);
    await automationTick(later(5));
    expect(await sent('treatment.feedback.reminder')).toBe(1);
    await automationTick(later(29));
    expect(await status(t.id)).toBe('ACTIVE');
    await automationTick(later(31));
    await automationTick(later(31));
    expect(await status(t.id)).toBe('PAUSED');
    expect([await sent('treatment.paused.member'), await sent('treatment.paused.therapist')]).toEqual([1, 1]);
    expect(await prisma.treatmentTask.count({ where: { treatmentId: t.id, title: { startsWith: 'הטיפול הושהה אוטומטית' } } })).toBe(1);
  });

  it('משוב סיום נשלח בסיום, ובאיחור רק תזכורות וחריגה בלי שינוי סטטוס', async () => {
    await defineFeedback('END');
    const t = await mk(4);
    await report(t, 4); // המכסה מוצתה: סיום אוטומטי
    expect(await status(t.id)).toBe('FINISHED');
    expect((await prisma.treatmentFeedback.findFirstOrThrow()).kind).toBe('END');
    await automationTick(later(31));
    expect(await status(t.id)).toBe('FINISHED');
    expect(await sent('treatment.feedback.reminder')).toBe(1);
    expect(await prisma.treatmentEvent.count({ where: { treatmentId: t.id, type: 'EXCEPTION', exceptionKind: 'MANUAL' } })).toBe(1);
  });
});

describe('תזכורות לעו"סית', () => {
  it('סמט בלי מטפל: משימה שבועית', async () => {
    const t = await mk(10, { track: 'SMAT', therapistId: null });
    const count = () => prisma.treatmentTask.count({ where: { treatmentId: t.id, title: { startsWith: 'סמט:' } } });
    await automationTick(later(3));
    expect(await count()).toBe(0);
    await automationTick(later(8));
    await automationTick(later(8));
    expect(await count()).toBe(1);
    await automationTick(later(16));
    expect(await count()).toBe(2);
  });

  it('שיחת חתך: מוצעת אחרי חודשיים, ועונים "אתקשר", "לא צריך" או "הזכר לי"', async () => {
    const t = await mk();
    await automationTick(later(0));
    const get = async () => (await api().get(`/api/treatments/${t.id}/check-in`)).body;
    expect(await get()).toMatchObject({ due: false });
    await prisma.psychologicalTreatment.update({ where: { id: t.id }, data: { checkInDate: '2020-01-01' } });
    expect((await get()).due).toBe(true);
    expect((await api().post(`/api/treatments/${t.id}/check-in`).send({ answer: 'SNOOZE' })).status).toBe(400);
    await api().post(`/api/treatments/${t.id}/check-in`).send({ answer: 'WILL_CALL' });
    expect((await get()).due).toBe(false);
    expect(await prisma.treatmentTask.count({ where: { treatmentId: t.id, title: { startsWith: 'שיחת חתך' } } })).toBe(1);
  });
});

describe('דוח תמונת מצב וייצוא', () => {
  it('סדר: פעילים, הסתיימו בחודש, מושהים; וב-CSV נוסחאות מנוטרלות', async () => {
    const active = await mk(20);
    const done = await mk(20);
    const paused = await mk(20);
    await api().post(`/api/treatments/${done.id}/finish`).send({ reason: 'GOAL' });
    await api().post(`/api/treatments/${paused.id}/pause`).send({ reason: 'OTHER_VIOLATION' });
    const now = new Date();
    const [year, m] = [now.getFullYear(), now.getMonth() + 1];
    await prisma.treatmentMonthlyReport.create({ data: { treatmentId: active.id, therapistId: active.therapistId, year, month: m, sessionsHeld: 5, ratePerSession: 300, copayPerSession: 50, status: 'APPROVED', notes: '=HYPERLINK("http://x")' } });
    const data = (await api().get(`/api/treatment-snapshot?year=${year}&month=${m}`)).body;
    expect(data.items.map((i: { id: number }) => i.id)).toEqual([active.id, done.id, paused.id]);
    expect(data.items[0]).toMatchObject({ heldInMonth: 5, heldTotal: 5, approved: 20, usage: '25%', status: 'פעיל' });
    // חודש אחר: מי שהסתיים בחודש הזה לא מופיע
    const other = (await api().get('/api/treatment-snapshot?year=2019&month=1')).body;
    expect(other.items.map((i: { id: number }) => i.id)).not.toContain(done.id);
    const csv = await api().get(`/api/treatment-snapshot/export?year=${year}&month=${m}`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.startsWith('﻿"מספר שפ""ח"')).toBe(true);
    expect(csv.text).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});

describe('הרשאות', () => {
  it('את שאלות המשוב משנה רק העו"סית הראשית; הדוח רק למי שיש גישה לשפ"ח', async () => {
    await ensureDefaultUsers();
    process.env.AUTH_DISABLED = '0';
    const users = await prisma.appUser.findMany();
    const by = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    const put = (role: string) => api().put('/api/treatment-feedback-templates/START').set(by(role)).send({ questions: [] });
    expect((await put('SOCIAL_WORKER')).status).toBe(403);
    expect((await put('LEAD_SOCIAL_WORKER')).status).toBe(200);
    for (const role of ['GENERAL_MANAGER', 'FINANCE_MANAGER', 'NURSE']) expect((await api().get('/api/treatment-snapshot/export?year=2026&month=1').set(by(role))).status).toBe(403);
    process.env.AUTH_DISABLED = '1';
  });
});
