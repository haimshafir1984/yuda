import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** דוחות מערכת: פעילות ושירות, וחברים. ייצוא ל-CSV */
const app = createApp();
const api = () => request(app);
const d = (s: string) => parseDateOnly(s);
let n = 0;

beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); n = 0; });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const member = (data: object = {}) => {
  n += 1;
  return prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: `050-000${String(n).padStart(4, '0')}`, phoneNormalized: `050000${String(n).padStart(4, '0')}`, joinDate: d('2026-01-01'), ...data } });
};

/** פעילות מפורסמת עם מפגש אחד בתאריך נתון */
async function activity(date: string, over: object = {}) {
  const w = await prisma.workshop.create({ data: { kind: 'WORKSHOP', name: 'סדנה בדויה', format: 'SINGLE', status: 'PUBLISHED', ...over } });
  const session = await prisma.workshopSession.create({ data: { workshopId: w.id, date: d(date) } });
  return { w, session };
}
async function enroll(workshopId: number, sessionId: number, memberId: number, status?: 'PRESENT' | 'ABSENT') {
  const r = await prisma.registration.create({ data: { memberId, workshopId } });
  if (status) await prisma.attendance.create({ data: { registrationId: r.id, sessionId, status } });
  return r;
}
const activityReport = async (q: string) => (await api().get(`/api/reports/activity?${q}`).expect(200)).body;
const row = (body: { rows: { key: string; units: number; registered: number; attended: number }[] }, key: string) => body.rows.find((r) => r.key === key);

describe('תקופת הדוח', () => {
  it('חודש, שנה, טווח ומההתחלה', async () => {
    await activity('2026-12-10');
    await activity('2027-01-10');
    expect(row(await activityReport('mode=month&year=2026&month=12'), 'WORKSHOP')?.units).toBe(1);
    expect(row(await activityReport('mode=year&year=2026'), 'WORKSHOP')?.units).toBe(1);
    expect(row(await activityReport('mode=range&from=2026-12-01&to=2027-01-31'), 'WORKSHOP')?.units).toBe(2);
    expect(row(await activityReport('mode=all'), 'WORKSHOP')?.units).toBe(2);
  });

  it('תקופה לא תקינה נדחית', async () => {
    for (const q of ['mode=month&year=2026', 'mode=month&year=2026&month=13', 'mode=range&from=2026-12-31&to=2026-12-01', 'mode=range&from=x&to=y', 'mode=other'])
      await api().get(`/api/reports/activity?${q}`).expect(400);
  });
});

describe('דוח פעילות ושירות', () => {
  it('סופר יחידות, נרשמים ומי שהגיע בפועל', async () => {
    const { w, session } = await activity('2026-12-10');
    await enroll(w.id, session.id, (await member()).id, 'PRESENT');
    await enroll(w.id, session.id, (await member()).id, 'ABSENT');
    await enroll(w.id, session.id, (await member()).id);
    const r = row(await activityReport('mode=month&year=2026&month=12'), 'WORKSHOP')!;
    expect(r).toMatchObject({ units: 1, registered: 3, attended: 1 });
  });

  it('בפעילות בלי בדיקת נוכחות, כל הנרשמים נחשבים כמשתתפים', async () => {
    const { w, session } = await activity('2026-12-10', { attendanceRequired: false });
    await enroll(w.id, session.id, (await member()).id);
    await enroll(w.id, session.id, (await member()).id);
    expect(row(await activityReport('mode=all'), 'WORKSHOP')).toMatchObject({ registered: 2, attended: 2 });
  });

  it('הרשמה שבוטלה, טיוטה, פעילות שבוטלה ואירוע פנימי לא נספרים', async () => {
    const { w, session } = await activity('2026-12-10');
    const r = await enroll(w.id, session.id, (await member()).id, 'PRESENT');
    await prisma.registration.update({ where: { id: r.id }, data: { status: 'CANCELLED' } });
    await activity('2026-12-11', { status: 'DRAFT' });
    await activity('2026-12-12', { status: 'CANCELLED' });
    await activity('2026-12-13', { isInternal: true });
    expect(row(await activityReport('mode=all'), 'WORKSHOP')).toMatchObject({ units: 1, registered: 0, attended: 0 });
  });

  it('מחלק אירועים לפי סוג: קבוע, סדרה, סוציאלי וחג', async () => {
    await activity('2026-12-10', { kind: 'EVENT', activityType: 'FIXED', fixedType: 'חמישי בחצר' });
    await activity('2026-12-11', { kind: 'EVENT', activityType: 'SERIES', seriesName: 'תכנית בדויה' });
    await activity('2026-12-12', { kind: 'EVENT', activityType: 'SOCIAL', isSocial: true, socialType: 'GENERAL' });
    await activity('2026-12-13', { kind: 'EVENT', activityType: 'REGULAR' });
    const labels = (await activityReport('mode=all')).rows.map((x: { label: string }) => x.label);
    expect(labels).toEqual(expect.arrayContaining(['אירוע קבוע: חמישי בחצר', 'תכנית סדרה: תכנית בדויה', 'אירועים סוציאליים', 'אירועים']));
  });

  it('שירותים: שפ"ח וגישור נספרים לפי חפיפה עם התקופה', async () => {
    const a = await member();
    const b = await member();
    await prisma.psychologicalTreatment.create({ data: { memberId: a.id, track: 'PRIVATE', approvedSessions: 10, status: 'ACTIVE', startDate: d('2026-11-01') } });
    await prisma.psychologicalTreatment.create({ data: { memberId: b.id, track: 'PRIVATE', approvedSessions: 10, status: 'FINISHED', startDate: d('2026-01-01'), endDate: d('2026-02-01') } });
    await prisma.mediationCase.create({ data: { memberId: a.id, mediator: 'מגשר בדוי', parents: 'FATHER,MOTHER', initiatedBy: 'MEMBER', startDate: d('2026-12-05') } });
    const body = await activityReport('mode=month&year=2026&month=12');
    expect(row(body, 'TREATMENT')).toMatchObject({ units: 1, registered: null, attended: 1 });
    expect(row(body, 'MEDIATION')).toMatchObject({ units: 1 });
  });

  it('שורות של מידע סוציאלי מוצגות רק למי שיש לו אזור סוציאלי', async () => {
    const a = await member();
    await prisma.psychologicalTreatment.create({ data: { memberId: a.id, track: 'PRIVATE', approvedSessions: 10, status: 'ACTIVE', startDate: d('2026-12-01') } });
    await activity('2026-12-10');
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const as = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    process.env.AUTH_DISABLED = '0';
    const manager = (await api().get('/api/reports/activity?mode=all').set(as('GENERAL_MANAGER')).expect(200)).body;
    const lead = (await api().get('/api/reports/activity?mode=all').set(as('LEAD_SOCIAL_WORKER')).expect(200)).body;
    expect(row(manager, 'WORKSHOP')?.units).toBe(1);
    expect(row(manager, 'TREATMENT')).toBeUndefined();
    expect(row(lead, 'TREATMENT')?.units).toBe(1);
  });

  it('ייצוא ל-CSV שנפתח באקסל, עם מרכאות מוכפלות', async () => {
    await activity('2026-12-10', { kind: 'EVENT', activityType: 'FIXED', fixedType: 'א"ב' });
    const res = await api().get('/api/reports/activity?mode=all&format=csv').expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain('"סוג פעילות או שירות"');
    expect(res.text).toContain(`"אירוע קבוע: א""ב"`);
  });
});

describe('דוח חברים', () => {
  it('חברים כרגע, פעילים בתקופה, חדשים ומועמדים בתהליך', async () => {
    const active = await member();
    await member({ status: 'INACTIVE' });
    await member({ joinDate: d('2026-12-05') });
    const { w, session } = await activity('2026-12-10');
    await enroll(w.id, session.id, active.id, 'PRESENT');
    for (const status of ['NEW', 'INVITED_GROUP', 'ACCEPTED', 'REJECTED'])
      await prisma.candidate.create({ data: { firstName: 'מועמד', lastName: 'בדוי', phone: '050-1', phoneNormalized: '0501', status } });
    const body = (await api().get('/api/reports/members?mode=month&year=2026&month=12').expect(200)).body;
    expect(body).toMatchObject({ currentMembers: 2, activeInPeriod: 1, newInPeriod: 1, candidatesInProcess: 2 });
    expect(body.activeByType.find((x: { key: string }) => x.key === 'WORKSHOP')?.members).toBe(1);
  });

  it('חבר שהשתתף בכמה פעילויות נספר פעם אחת', async () => {
    const m = await member();
    for (const day of ['2026-12-10', '2026-12-11']) {
      const { w, session } = await activity(day);
      await enroll(w.id, session.id, m.id, 'PRESENT');
    }
    expect((await api().get('/api/reports/members?mode=all').expect(200)).body.activeInPeriod).toBe(1);
  });

  it('ייצוא ל-CSV', async () => {
    await member();
    const res = await api().get('/api/reports/members?mode=all&format=csv').expect(200);
    expect(res.text).toContain('חברים בחצר כרגע');
  });
});

describe('הרשאות', () => {
  it('מנהלת כספים ואחות לא רואות דוחות, ועו"סית ורכז אירועים כן', async () => {
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const as = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    process.env.AUTH_DISABLED = '0';
    for (const role of ['FINANCE_MANAGER', 'NURSE']) await api().get('/api/reports/members?mode=all').set(as(role)).expect(403);
    for (const role of ['LEAD_SOCIAL_WORKER', 'SOCIAL_WORKER', 'WORKSHOP_MANAGER', 'GENERAL_MANAGER']) await api().get('/api/reports/members?mode=all').set(as(role)).expect(200);
  });
});
