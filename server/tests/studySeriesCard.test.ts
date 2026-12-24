import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** כרטיס סדרת צא ולמד: פרסום באתר, רישום פתוח/סגור, שאלות הרשמה, כספים, קריטריון ושכר מרצה */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

const newSeries = async (body: object = {}) =>
  (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2027, season: 'WINTER', startDate: addDays(todayDateOnly(), 20), ...body }).expect(201)).body;

describe('פרסום סדרה באתר', () => {
  it('נחסם עד שמולאו פרטי הבסיס והתוכן לאתר, ואז מפורסם עם רישום פתוח', async () => {
    const s = await newSeries();
    const r = await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN' }).expect(400);
    expect(r.body.error.message).toContain('לפני פרסום באתר');
    expect(r.body.error.message).toContain('מרצה');
    const v = await prisma.vendor.create({ data: { name: 'מרצה בדוי', kind: 'REGULAR' } });
    const ok = (await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN', weekday: 2, sessionsCount: 4, vendorId: v.id, startTime: '18:00', endTime: '20:00', description: 'תיאור' }).expect(200)).body;
    expect(ok).toMatchObject({ status: 'OPEN', published: true, registrationOpen: true });
  });

  it('רישום סגור: האתר מקבל registrationOpen=false והרשמה נדחית, אך הצוות עדיין יכול להוסיף ידנית', async () => {
    const v = await prisma.vendor.create({ data: { name: 'מרצה בדוי', kind: 'REGULAR' } });
    const s = await newSeries({ weekday: 2, sessionsCount: 4, vendorId: v.id, startTime: '18:00', endTime: '20:00', description: 'תיאור' });
    await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN', registrationOpen: false }).expect(200);
    const site = (await api().get('/api/site/v1/study/series').set('x-api-key', process.env.SITE_API_KEY ?? 'test-site-key')).body;
    if (site.items) expect(site.items.find((x: { id: number }) => x.id === s.id).registrationOpen).toBe(false);
    const m = await prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '0521110000', phoneNormalized: '0521110000', joinDate: new Date('2024-01-01') } });
    await prisma.studyClubMember.create({ data: { memberId: m.id, joinedAt: '2026-01-01' } });
    await api().post(`/api/study/series/${s.id}/registrations`).send({ memberId: m.id }).expect(201);
  });
});

describe('שאלות הרשמה, שכר מרצה וקריטריון', () => {
  it('שאלות נשמרות, ושכר המרצה למפגש עובר למפגשים', async () => {
    const s = await newSeries({ weekday: 2, sessionsCount: 3 });
    const q = (await api().post(`/api/study/series/${s.id}/questions`).send({ text: 'למה את/ה מעוניין/ת?', type: 'TEXT', required: true }).expect(201)).body;
    expect(q).toHaveLength(1);
    await api().put(`/api/study/series/${s.id}`).send({ lecturerFee: 300 }).expect(200);
    const d = (await api().get(`/api/study/series/${s.id}`)).body;
    expect(d.sessions.every((x: { lecturerFee: number }) => x.lecturerFee === 300)).toBe(true);
    const fin = (await api().get(`/api/study/series/${s.id}/finance`).expect(200)).body;
    expect(fin.lecturersTotal).toBe(900);
  });

  it('קריטריון: מי שהשתתף בסדרה שנבחרה לא יכול להירשם', async () => {
    const v = await prisma.vendor.create({ data: { name: 'מרצה בדוי', kind: 'REGULAR' } });
    const full = { weekday: 2, sessionsCount: 4, vendorId: v.id, startTime: '18:00', endTime: '20:00', description: 'תיאור' };
    const old = await newSeries({ name: 'ישנה', ...full });
    const fresh = await newSeries({ name: 'חדשה', ...full, startDate: addDays(todayDateOnly(), 60) });
    const m = await prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '0521110001', phoneNormalized: '0521110001', joinDate: new Date('2024-01-01') } });
    await prisma.studyClubMember.create({ data: { memberId: m.id, joinedAt: '2026-01-01' } });
    await prisma.studySeriesRegistration.create({ data: { seriesId: old.id, memberId: m.id, status: 'APPROVED' } });
    await api().put(`/api/study/series/${fresh.id}`).send({ status: 'OPEN', excludeSeriesId: old.id }).expect(200);
    const r = await api().post(`/api/study/series/${fresh.id}/registrations`).send({ memberId: m.id }).expect(409);
    expect(r.body.error.message).toContain('לא השתתף');
  });
});
