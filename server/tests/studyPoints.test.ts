import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { lastReset, memberPoints, sendMonthlySummaries, sendResetReminders } from '../src/services/studyPointsService';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** נקודות צא ולמד: נוכחות ודייקנות, בונוסים, איפוס ותזכורות */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

const member = async (n = 1) => (await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'לומד', phone: `050-222000${n}` }).expect(201)).body.id as number;
const clubMember = async (memberId: number) => {
  await api().post('/api/study/club/candidates').send({ memberId }).expect(201);
  const c = (await api().get('/api/study/club').expect(200)).body.candidates.find((x: { memberId: number }) => x.memberId === memberId);
  await api().post(`/api/study/candidates/${c.id}/decide`).send({ decision: 'APPROVE' }).expect(200);
};
/** סדרה של 4 מפגשים שבועיים בעבר, עם משתתף אחד מאושר */
const series = async (memberId: number) => {
  const s = (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2026, season: 'WINTER', weekday: 0, startDate: '2026-01-04', sessionsCount: 4 }).expect(201)).body;
  await prisma.studySeriesRegistration.create({ data: { seriesId: s.id, memberId, status: 'APPROVED' } });
  const d = (await api().get(`/api/study/series/${s.id}`).expect(200)).body;
  return { id: s.id as number, reg: d.registrations[0].id as number, sessions: d.sessions.map((x: { id: number }) => x.id) as number[] };
};
const mark = (sid: number, reg: number, flags: { onTime?: boolean; back?: boolean } = {}) =>
  api().put(`/api/study/sessions/${sid}/attendance`).send({ held: true, presentRegistrationIds: [reg], onTimeIds: flags.onTime ? [reg] : [], backOnTimeIds: flags.back ? [reg] : [] }).expect(200);

describe('נקודות צא ולמד', () => {
  it('נוכחות, דייקנות, בונוס מעורבות ובונוס סיום רק אחרי סגירה', async () => {
    const m = await member();
    await clubMember(m);
    const s = await series(m);
    for (const id of s.sessions) await mark(id, s.reg, { onTime: true, back: true });
    expect((await memberPoints(m)).balance).toBe(80);
    await api().put(`/api/study/registrations/${s.reg}/bonus`).send({ points: 10 }).expect(400);
    await api().put(`/api/study/registrations/${s.reg}/bonus`).send({ points: 15 }).expect(200);
    await api().put(`/api/study/registrations/${s.reg}/bonus`).send({ points: 25 }).expect(200);
    await api().post(`/api/study/series/${s.id}/points-close`).expect(200);
    expect((await memberPoints(m)).balance).toBe(80 + 25 + 20);
    // שמירת נוכחות בלי שדות הדייקנות לא מוחקת אותם
    await api().put(`/api/study/sessions/${s.sessions[0]}/attendance`).send({ held: true, presentRegistrationIds: [s.reg] }).expect(200);
    expect((await memberPoints(m)).balance).toBe(125);
    // איחור אחד מבטל את בונוס הסיום
    await mark(s.sessions[1], s.reg, { back: true });
    expect((await memberPoints(m)).balance).toBe(100);
    expect((await api().get('/api/study/club').expect(200)).body.members[0].points).toBe(100);
    expect((await api().get(`/api/members/${m}/study`).expect(200)).body.points.balance).toBe(100);
  });

  it('אי אפשר לסגור סדרה כשיש מפגש שלא סומן', async () => {
    const m = await member();
    const s = await series(m);
    await api().post(`/api/study/series/${s.id}/points-close`).expect(409);
  });

  it('הטבת הצטרפות בתקופת ההשקה, פעם אחת בחיים', async () => {
    await api().put('/api/study/points/settings').send({ launchStart: '2000-01-01', launchEnd: null, resetDay: null }).expect(400);
    await api().put('/api/study/points/settings').send({ launchStart: '2000-01-01', launchEnd: '2100-01-01', resetDay: null }).expect(200);
    const m = await member();
    await clubMember(m);
    expect((await memberPoints(m)).balance).toBe(50);
    await prisma.studyClubMember.updateMany({ data: { status: 'INACTIVE' } });
    await clubMember(m);
    expect((await memberPoints(m)).balance).toBe(50);
  });

  it('איפוס שנתי, תזכורת חודש לפני, וסיכום חודשי שנשלח פעם אחת', async () => {
    expect(lastReset('09-01', '2026-08-31')).toBe('2025-09-01');
    expect(lastReset('09-01', '2026-09-01')).toBe('2026-09-01');
    const m = await member();
    await clubMember(m);
    const s = await series(m);
    await mark(s.sessions[0], s.reg, { onTime: true });
    expect(await sendMonthlySummaries('2026-02-01')).toBe(1);
    expect(await sendMonthlySummaries('2026-02-02')).toBe(0);
    const mail = await prisma.outboxMessage.findFirst({ where: { templateKey: 'study.points.summary' } });
    expect(mail!.body).toContain('10 נקודות על נוכחות במפגשים');
    expect(mail!.body).not.toContain('חזרה בזמן');
    await api().put('/api/study/points/settings').send({ launchStart: null, launchEnd: null, resetDay: '01-01' }).expect(200); // איפוס שכבר עבר בשנת 2026, כדי שהבדיקה לא תלויה בתאריך היום
    expect(await sendResetReminders('2026-11-30')).toBe(0);
    expect(await sendResetReminders('2026-12-01')).toBe(1);
    expect(await sendResetReminders('2026-12-02')).toBe(0);
  });

  it('תזכורת לחברי מועדון לפי מספר הסדרות השנה', async () => {
    const m = await member();
    await clubMember(m);
    expect((await api().post('/api/study/club/remind').send({ kind: 'NONE' }).expect(200)).body.sent).toBe(1);
    expect((await api().post('/api/study/club/remind').send({ kind: 'ONE' }).expect(200)).body.sent).toBe(0);
  });
});
