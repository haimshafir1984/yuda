import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** נוכחות בסדרת צא ולמד: סימון בודד (נכח, הגיע בזמן, חזר בזמן) וקישור אישי לנייד */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

async function setup(sessionDate = addDays(todayDateOnly(), -1)) {
  const s = (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2027, season: 'WINTER', startDate: sessionDate }).expect(201)).body;
  const series = await prisma.studySeries.findUniqueOrThrow({ where: { id: s.id } });
  const session = await prisma.studySeriesSession.create({ data: { seriesId: series.id, date: sessionDate, startTime: '18:00', endTime: '20:00' } });
  const m = await prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '0521110000', phoneNormalized: '0521110000', joinDate: new Date('2024-01-01') } });
  const reg = await prisma.studySeriesRegistration.create({ data: { seriesId: series.id, memberId: m.id, status: 'APPROVED' } });
  const pending = await prisma.studySeriesRegistration.create({ data: { seriesId: series.id, memberId: (await prisma.member.create({ data: { firstName: 'רון', lastName: 'בדוי', phone: '0521110001', phoneNormalized: '0521110001', joinDate: new Date('2024-01-01') } })).id, status: 'PENDING' } });
  return { session, reg, pending };
}

describe('סימון בודד', () => {
  it('נכח, בזמן וחזר בזמן נשמרים, והמפגש נחשב שהתקיים', async () => {
    const { session, reg } = await setup();
    await api().put(`/api/study/sessions/${session.id}/attendance-mark`).send({ registrationId: reg.id, present: true }).expect(200);
    await api().put(`/api/study/sessions/${session.id}/attendance-mark`).send({ registrationId: reg.id, present: true, onTime: true, backOnTime: true }).expect(200);
    expect(await prisma.studySeriesAttendance.findFirstOrThrow({ where: { sessionId: session.id } })).toMatchObject({ onTime: true, backOnTime: true });
    expect((await prisma.studySeriesSession.findUniqueOrThrow({ where: { id: session.id } })).held).toBe(true);
    await api().put(`/api/study/sessions/${session.id}/attendance-mark`).send({ registrationId: reg.id, present: false }).expect(200);
    expect(await prisma.studySeriesAttendance.count({ where: { sessionId: session.id } })).toBe(0);
  });

  it('לא מסמנים במפגש עתידי ולא למי שלא אושר', async () => {
    const f = await setup(addDays(todayDateOnly(), 3));
    await api().put(`/api/study/sessions/${f.session.id}/attendance-mark`).send({ registrationId: f.reg.id, present: true }).expect(409);
    const p = await setup();
    await api().put(`/api/study/sessions/${p.session.id}/attendance-mark`).send({ registrationId: p.pending.id, present: true }).expect(400);
  });
});

describe('קישור לנייד', () => {
  it('נשלח במייל, הדף הציבורי מציג שמות בלבד, ואפשר לסמן דרכו', async () => {
    const { session, reg } = await setup();
    await api().post(`/api/study/sessions/${session.id}/attendance-link`).send({ email: 'staff@example.test' }).expect(200);
    const msg = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'attendance.link' } });
    const token = /study-attendance\/([\w-]+)/.exec(msg.body)![1];
    const info = (await api().get(`/api/public/study-attendance/${token}`).expect(200)).body;
    expect(info).toMatchObject({ seriesName: 'סדרה בדויה', started: true, rows: [{ registrationId: reg.id, name: 'דנה בדויה', present: false }] });
    expect(JSON.stringify(info)).not.toContain('0521110000');
    const after = (await api().put(`/api/public/study-attendance/${token}`).send({ registrationId: reg.id, present: true, onTime: true }).expect(200)).body;
    expect(after.rows[0]).toMatchObject({ present: true, onTime: true, backOnTime: false });
    expect(after.summary).toEqual({ registered: 1, present: 1 });
  });

  it('קישור שפג תוקף נדחה', async () => {
    const { session } = await setup();
    await api().post(`/api/study/sessions/${session.id}/attendance-link`).send({ email: 'staff@example.test' }).expect(200);
    await prisma.studyAttendanceLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const msg = await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'attendance.link' } });
    await api().get(`/api/public/study-attendance/${/study-attendance\/([\w-]+)/.exec(msg.body)![1]}`).expect(410);
  });
});
