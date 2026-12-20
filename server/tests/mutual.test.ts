import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { grantFor } from '../src/services/mutualService';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;
const mkMember = async () => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'דנה', lastName: `אלו${seq}`, phone: `053-81000${String(seq).padStart(2, '0')}`, birthYear: 1999 });
  expect(r.status).toBe(201);
  return r.body.id as number;
};
const mkCycle = async (over: Record<string, unknown> = {}) => {
  const r = await api().post('/api/mutual/cycles').send({ name: 'אלו לאלו', year: 2027, plannedSessions: 4, deductionPerAbsence: 100, ...over });
  expect(r.status).toBe(201);
  return r.body;
};
/** מועמד שהתקבל */
const accepted = async (cycleId: number) => {
  const memberId = await mkMember();
  const c = await api().post(`/api/mutual/cycles/${cycleId}/candidates`).send({ memberId });
  const cand = c.body.candidates.find((x: { memberId: number }) => x.memberId === memberId);
  const a = await api().post(`/api/mutual/candidates/${cand.id}/accept`);
  expect(a.status).toBe(200);
  return a.body.participants.find((p: { memberId: number }) => p.memberId === memberId).id as number;
};

beforeEach(async () => {
  await resetDb();
});

describe('אלו לאלו', () => {
  it('ברירות מחדל לפי האפיון: מלגה 1200 ו-40 מקומות; חובה מספר מפגשים', async () => {
    const c = await mkCycle();
    expect(c).toMatchObject({ scholarshipAmount: 1200, capacity: 40, status: 'UPCOMING', deductionPerAbsence: 100, plannedSessions: 4 });
    const bad = await api().post('/api/mutual/cycles').send({ name: 'x', year: 2027 });
    expect(bad.status).toBe(400);
  });

  it('המלגה יורדת על כל היעדרות במפגש שהתקיים, ולא יורדת מתחת לאפס', () => {
    const c = { scholarshipAmount: 1200, deductionPerAbsence: 300 };
    expect(grantFor(c, 4, 4)).toEqual({ absences: 0, amount: 1200 });
    expect(grantFor(c, 4, 3)).toEqual({ absences: 1, amount: 900 });
    expect(grantFor(c, 6, 0)).toEqual({ absences: 6, amount: 0 });
  });

  it('מועמד מתקבל למשתתף, מקום תפוס אחרי המכסה, ואי אפשר להגיש פעמיים', async () => {
    const c = await mkCycle({ capacity: 1 });
    await accepted(c.id);
    const m2 = await mkMember();
    const cand = (await api().post(`/api/mutual/cycles/${c.id}/candidates`).send({ memberId: m2 })).body.candidates.at(-1);
    expect((await api().post(`/api/mutual/cycles/${c.id}/candidates`).send({ memberId: m2 })).status).toBe(409);
    const full = await api().post(`/api/mutual/candidates/${cand.id}/accept`);
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('CYCLE_FULL');
    const rej = await api().post(`/api/mutual/candidates/${cand.id}/reject`).send({ reason: 'המחזור התמלא' });
    expect(rej.body.candidates.at(-1)).toMatchObject({ status: 'REJECTED' });
    expect((await api().post(`/api/mutual/candidates/${cand.id}/accept`)).status).toBe(409); // כבר הוחלט
  });

  it('נוכחות מחשבת מלגה: היעדרויות רק מהמפגשים שהתקיימו', async () => {
    const c = await mkCycle();
    const a = await accepted(c.id);
    const b = await accepted(c.id);
    const days = await api().post(`/api/mutual/cycles/${c.id}/sessions`).send({ dates: ['2027-01-05', '2027-01-12', '2027-01-19'] });
    const [s1, s2, s3] = days.body.sessions.map((s: { id: number }) => s.id);
    await api().put(`/api/mutual/sessions/${s1}/attendance`).send({ held: true, participantIds: [a, b] }).expect(200);
    await api().put(`/api/mutual/sessions/${s2}/attendance`).send({ held: true, participantIds: [a] }).expect(200);
    await api().put(`/api/mutual/sessions/${s3}/attendance`).send({ held: false }).expect(200); // לא התקיים: לא נספר
    const d = (await api().get(`/api/mutual/cycles/${c.id}`)).body;
    const row = (id: number) => d.participants.find((p: { id: number }) => p.id === id);
    expect(row(a)).toMatchObject({ held: 2, attended: 2, absences: 0, scholarship: 1200 });
    expect(row(b)).toMatchObject({ held: 2, attended: 1, absences: 1, scholarship: 1100 });
    expect(d.totalScholarships).toBe(2300);
    expect((await api().delete(`/api/mutual/sessions/${s1}`)).status).toBe(409); // סומנה בו נוכחות
  });

  it('בחודש שבו המחזור הסתיים הוא מופיע בדוח המלגות החודשי, ולא לפני כן', async () => {
    const c = await mkCycle();
    const a = await accepted(c.id);
    const s = (await api().post(`/api/mutual/cycles/${c.id}/sessions`).send({ dates: ['2027-01-05'] })).body.sessions[0].id;
    await api().put(`/api/mutual/sessions/${s}/attendance`).send({ held: true, participantIds: [a] });
    const month = new Date().toISOString().slice(0, 7);
    expect((await api().get(`/api/scholarships/report?month=${month}`)).body.rows).toHaveLength(0);
    await api().put(`/api/mutual/cycles/${c.id}`).send({ status: 'FINISHED' }).expect(200);
    const rep = (await api().get(`/api/scholarships/report?month=${month}`)).body;
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]).toMatchObject({ amount: 1200, held: 1, attended: 1 });
    expect((await api().get(`/api/members/${rep.rows[0].memberId}/mutual`)).body[0]).toMatchObject({ scholarship: 1200, cycleStatus: 'FINISHED' });
  });
});
