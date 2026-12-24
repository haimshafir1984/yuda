import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { courseTotal, maxGrant, studyGrant } from '../src/services/studyGrant';
import { resetDb } from './helpers';

/** מלגה בסדרות צא ולמד: מחושבת לפי הטבלה "קורסים צא ולמד" בקובץ שהאפיון מפנה אליו */
const app = createApp();
const api = () => request(app);
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; delete process.env.SITE_API_KEY; await resetDb(); await ensureDefaultTemplates(); n = 0; });

describe('טבלת המלגה', () => {
  it('לפי מספר המפגשים בקורס וכמה מהם השתתף', () => {
    expect([studyGrant(10, 10), studyGrant(10, 9), studyGrant(10, 8), studyGrant(10, 7)]).toEqual([1000, 800, 600, 0]);
    expect([studyGrant(6, 6), studyGrant(6, 5), studyGrant(6, 4), studyGrant(6, 3)]).toEqual([600, 400, 200, 0]);
    expect([studyGrant(5, 5), studyGrant(5, 4), studyGrant(5, 3), studyGrant(5, 2)]).toEqual([600, 400, 200, 0]);
    expect([studyGrant(4, 4), studyGrant(4, 3), studyGrant(4, 2)]).toEqual([400, 200, 0]);
    expect([studyGrant(3, 3), studyGrant(3, 2), studyGrant(3, 1)]).toEqual([400, 200, 0]);
  });

  it('מספר מפגשים שלא בטבלה לא מקבל סכום מומצא; המלגה המרבית היא של מי שהשתתף בכל המפגשים', () => {
    expect(studyGrant(8, 8)).toBeNull();
    expect(studyGrant(null, 0)).toBeNull();
    expect(maxGrant(6)).toBe(600);
    expect(maxGrant(7)).toBeNull();
  });

  it('בסדרה שהסתיימה סופרים את המפגשים שהתקיימו בפועל', () => {
    const sessions = [{ held: true }, { held: true }, { held: false }, { held: true }];
    expect(courseTotal({ status: 'FINISHED', sessionsCount: 4, sessions })).toBe(3);
    expect(courseTotal({ status: 'OPEN', sessionsCount: 4, sessions })).toBe(4);
  });
});

describe('מלגה בכרטיס הסדרה ובכרטיס החבר', () => {
  it('מחושבת לכל משתתף רק בסיום הסדרה, ומוצגת גם בכרטיס החבר', async () => {
    n += 1;
    const m = await prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '0520009999', phoneNormalized: '0520009999', joinDate: parseDateOnly('2024-01-01'), birthYear: 1998 } });
    await prisma.studyClubMember.create({ data: { memberId: m.id, joinedAt: '2026-01-01' } });
    const start = addDays(todayDateOnly(), 10);
    const s = (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2027, season: 'SUMMER', weekday: 2, sessionsCount: 4, startDate: start }).expect(201)).body;
    await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN', vendorId: 1, startTime: '18:00', endTime: '20:00', description: 'תיאור לאתר' }).expect(200);
    expect((await api().get(`/api/study/series/${s.id}`)).body.participationGrant).toBe(400);
    expect((await api().get(`/api/study/series/${s.id}`)).body.seasonLabel).toBe('קיץ-אלול');
    const reg = (await api().post(`/api/study/series/${s.id}/registrations`).send({ memberId: m.id }).expect(201)).body;
    const regId = (await api().get(`/api/study/series/${s.id}`)).body.registrations[0].id as number;
    expect(reg).toBeTruthy();
    await api().post(`/api/study/registrations/${regId}/decide`).send({ decision: 'APPROVE' }).expect(200);
    // המפגשים עוברים לעבר, כדי שאפשר יהיה לסמן נוכחות
    const sess = await prisma.studySeriesSession.findMany({ where: { seriesId: s.id }, orderBy: { date: 'asc' } });
    for (const [i, x] of sess.entries()) await prisma.studySeriesSession.update({ where: { id: x.id }, data: { date: addDays(todayDateOnly(), -28 + i * 7) } });
    const d = (await api().get(`/api/study/series/${s.id}`)).body;
    // שלושה מפגשים התקיימו והחברה הגיעה לשניים מהם; מפגש רביעי לא התקיים
    const [a, b, c, e] = d.sessions as { id: number }[];
    await api().put(`/api/study/sessions/${a.id}/attendance`).send({ held: true, presentRegistrationIds: [regId] }).expect(200);
    await api().put(`/api/study/sessions/${b.id}/attendance`).send({ held: true, presentRegistrationIds: [regId] }).expect(200);
    await api().put(`/api/study/sessions/${c.id}/attendance`).send({ held: true, presentRegistrationIds: [] }).expect(200);
    await api().put(`/api/study/sessions/${e.id}/attendance`).send({ held: false, presentRegistrationIds: [] }).expect(200);
    let row = (await api().get(`/api/study/series/${s.id}`)).body.registrations[0];
    expect(row.scholarship).toBeNull(); // הסדרה עוד לא הסתיימה
    expect(row.points).toBeGreaterThan(0);
    expect((await api().get(`/api/members/${m.id}/study`)).body.series[0].scholarship).toBeNull();

    await api().put(`/api/study/series/${s.id}`).send({ status: 'FINISHED' }).expect(200);
    row = (await api().get(`/api/study/series/${s.id}`)).body.registrations[0];
    expect(row.scholarship).toBe(200); // 3 מפגשים שהתקיימו והגיעה ל-2: לפי הטבלה של 3 מפגשים 200
    expect((await api().get(`/api/members/${m.id}/study`)).body.series[0]).toMatchObject({ scholarship: 200, seriesId: s.id });
  });
});

describe('שינוי תאריך התחלה', () => {
  it('מייצר את המפגשים מחדש כל עוד לא סומנה נוכחות', async () => {
    const s = (await api().post('/api/study/series').send({ name: 'סדרה בדויה', year: 2027, season: 'WINTER', weekday: 2, sessionsCount: 3, startDate: addDays(todayDateOnly(), 10) }).expect(201)).body;
    const before = (await api().get(`/api/study/series/${s.id}`)).body.sessions.map((x: { date: string }) => x.date);
    expect(before).toHaveLength(3);
    const newStart = addDays(todayDateOnly(), 40);
    const after = (await api().put(`/api/study/series/${s.id}`).send({ startDate: newStart }).expect(200)).body.sessions.map((x: { date: string }) => x.date);
    expect(after).toHaveLength(3);
    expect(after[0] >= newStart).toBe(true);
    expect(after[0]).not.toBe(before[0]);
  });
});
