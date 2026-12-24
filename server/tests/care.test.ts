import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
const year = new Date().getFullYear();
let seq = 0;

/** חבר שעומד בתנאי השיוך: גיל 25, רווק, בלי ילדים */
const mkMember = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'תמר', lastName: `תכנית${seq}`, phone: `053-80000${String(seq).padStart(2, '0')}`, birthYear: year - 25, maritalStatus: 'SINGLE', childrenCount: 0, ...over });
  expect(r.status).toBe(201);
  return r.body.id as number;
};
const mkPlan = async (memberId: number, over: Record<string, unknown> = {}) => {
  const r = await api().post('/api/plans').send({ memberId, socialWorker: 'אורית לביא', ...over });
  expect(r.status).toBe(201);
  return r.body;
};
const build = (id: number) =>
  api().put(`/api/plans/${id}`).send({
    background: 'רקע',
    needs: [{ code: 'WORK_EDUCATION', detail: 'השלמת בגרויות' }],
    externalCurrent: [{ type: 'REHAB_BASKET', provider: 'HEALTH_MINISTRY', detail: 'חונך' }],
    responses: [{ code: 'SW_ACCOMPANIMENT', detail: 'ליווי שוטף' }, { code: 'WORKSHOPS', detail: 'סדנת קריירה' }, { code: 'REF:MENTORING', detail: 'מנטורינג' }],
  });
const startedPlan = async (memberId: number) => {
  const p = await mkPlan(memberId);
  await build(p.id);
  const r = await api().post(`/api/plans/${p.id}/start`);
  expect(r.status).toBe(200);
  return r.body;
};
const member = async (id: number) => (await api().get(`/api/members/${id}`)).body;
const meeting = (planId: number, over: Record<string, unknown> = {}) =>
  api().post(`/api/plans/${planId}/entries`).send({ kind: 'MEETING', date: todayDateOnly(), summary: 'סיכום', ...over });

beforeEach(async () => {
  await resetDb();
});

describe('שיוך לביטוח לאומי', () => {
  it('אי אפשר לשייך דרך כרטיס החבר; רק התנעת תכנית משייכת, וסיום מסיר', async () => {
    const id = await mkMember({ nationalInsurance: true });
    expect((await member(id)).nationalInsurance).toBe(false);
    await api().put(`/api/members/${id}`).send({ firstName: 'תמר', lastName: 'x', phone: '053-8999999', birthYear: year - 25, maritalStatus: 'SINGLE', childrenCount: 0, nationalInsurance: true });
    expect((await member(id)).nationalInsurance).toBe(false);

    const draft = await mkPlan(id, {});
    expect(draft).toMatchObject({ status: 'DRAFT' });
    expect((await member(id)).nationalInsurance).toBe(false); // פתיחה אינה משייכת
  });

  it('התנעה משייכת, וסיום תכנית מסיר את השיוך', async () => {
    const id = await mkMember();
    const p = await startedPlan(id);
    expect(p).toMatchObject({ status: 'ACTIVE', subsidized: true, startedAt: todayDateOnly(), plannedEndDate: addDays(todayDateOnly(), 365) });
    expect((await member(id)).nationalInsurance).toBe(true);
    expect((await api().post(`/api/plans/${p.id}/finish`).send({ reason: 'GOAL_ACHIEVED' })).status).toBe(400); // חסר דירוג
    const fin = await api().post(`/api/plans/${p.id}/finish`).send({ reason: 'GOAL_ACHIEVED', successRating: 4, whatHelped: 'התמדה' });
    expect(fin.body).toMatchObject({ status: 'FINISHED', successRating: 4 });
    expect((await member(id)).nationalInsurance).toBe(false);
  });

  it('המכסה השנתית חוסמת התנעה, ומתפנה כשתכנית מסתיימת', async () => {
    await api().put('/api/care-meta/quota').send({ limit: 1 });
    const first = await startedPlan(await mkMember());
    const second = await mkPlan(await mkMember());
    await build(second.id);
    const blocked = await api().post(`/api/plans/${second.id}/start`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('QUOTA_FULL');
    await api().post(`/api/plans/${first.id}/finish`).send({ reason: 'DROPOUT', successRating: 2 });
    expect((await api().post(`/api/plans/${second.id}/start`)).status).toBe(200);
    expect((await api().get('/api/care-meta')).body.quota).toMatchObject({ limit: 1, used: 1 });
  });

  it('מי שלא עומד בתנאים: אזהרה עם הסיבות; להמשיך אפשר רק באישור יהודה, בלי שיוך ובלי מכסה', async () => {
    const id = await mkMember({ birthYear: year - 40, maritalStatus: 'MARRIED', childrenCount: 2 });
    const warn = await api().post('/api/plans').send({ memberId: id, socialWorker: 'אורית לביא' });
    expect(warn.status).toBe(422);
    expect(warn.body.error.code).toBe('NOT_ELIGIBLE_BTL');
    expect(warn.body.error.details.reasons).toHaveLength(3);
    expect((await api().post('/api/plans').send({ memberId: id, socialWorker: 'אורית לביא', acceptException: true })).status).toBe(400);
    await api().put('/api/care-meta/quota').send({ limit: 0 });
    const p = await mkPlan(id, { acceptException: true, yehudaApproval: true });
    expect(p).toMatchObject({ subsidized: false, exceptionApproved: true });
    await build(p.id);
    expect((await api().post(`/api/plans/${p.id}/start`)).status).toBe(200); // אינה תופסת מקום במכסה
    expect((await member(id)).nationalInsurance).toBe(false);
  });

  it('נתונים חסרים בכרטיס (מצב משפחתי, ילדים) נחשבים אי-עמידה', async () => {
    const id = await mkMember({ maritalStatus: null, childrenCount: null });
    const r = await api().post('/api/plans').send({ memberId: id, socialWorker: 'אורית לביא' });
    expect(r.body.error.details.reasons.join(' ')).toContain('חסר');
  });
});

describe('בניית תכנית ומחזור חיים', () => {
  it('ליווי עו"ס לא מסומן מראש וחובה; אי אפשר להתניע בלי צורך, מענה וליווי; תכנית פתוחה אחת לחבר', async () => {
    const id = await mkMember();
    const p = await mkPlan(id);
    expect(p.responses).toEqual([]);
    expect((await api().post(`/api/plans/${p.id}/start`)).body.error.code).toBe('PLAN_INCOMPLETE');
    const upd = await build(p.id);
    expect(upd.body.responses.map((r: { code: string }) => r.code)).toContain('SW_ACCOMPANIMENT');
    expect((await api().put(`/api/plans/${p.id}`).send({ responses: [{ code: 'לא קיים', detail: '' }] })).status).toBe(400);
    expect((await api().post('/api/plans').send({ memberId: id, socialWorker: 'x' })).body.error.code).toBe('PLAN_EXISTS');
  });

  it('בלי ליווי עו"ס מסומן אי אפשר להתניע, גם כשיש צורך ומענים אחרים', async () => {
    const p = await mkPlan(await mkMember());
    await api().put(`/api/plans/${p.id}`).send({ needs: [{ code: 'WORK_EDUCATION', detail: '' }], responses: [{ code: 'WORKSHOPS', detail: '' }] }).expect(200);
    const r = await api().post(`/api/plans/${p.id}/start`);
    expect(r.status).toBe(422);
    expect(r.body.error.message).toContain('ליווי עו"ס');
  });

  it('רקע חובה, ופירוט קצר חובה ליד כל צורך ומענה שסומנו: בלי זה אי אפשר להתניע, אבל אפשר לשמור טיוטה', async () => {
    const p = await mkPlan(await mkMember());
    const draft = { needs: [{ code: 'WORK_EDUCATION', detail: '' }], responses: [{ code: 'SW_ACCOMPANIMENT', detail: 'ליווי' }, { code: 'WORKSHOPS', detail: 'סדנה' }] };
    await api().put(`/api/plans/${p.id}`).send({ ...draft, background: '' }).expect(200);
    expect((await api().post(`/api/plans/${p.id}/start`)).body.error.message).toContain('הרקע');
    await api().put(`/api/plans/${p.id}`).send({ background: 'רקע' }).expect(200);
    expect((await api().post(`/api/plans/${p.id}/start`)).body.error.message).toContain('פירוט קצר');
    await api().put(`/api/plans/${p.id}`).send({ needs: [{ code: 'WORK_EDUCATION', detail: 'בגרויות' }] }).expect(200);
    expect((await api().post(`/api/plans/${p.id}/start`)).status).toBe(200);
  });

  it('הצורך "מיצוי זכויות ותיווך לשירותים" בוטל: לא מוצע בבחירה, אבל תכנית ישנה שהוגדר בה עדיין נשמרת', async () => {
    const groups = (await api().get('/api/care-meta')).body.needGroups as { items: Record<string, string> }[];
    expect(groups.some((g) => 'RIGHTS_MEDIATION' in g.items)).toBe(false);
    const p = await mkPlan(await mkMember());
    expect((await api().put(`/api/plans/${p.id}`).send({ needs: [{ code: 'RIGHTS_MEDIATION', detail: 'ישן' }] })).status).toBe(200);
  });

  it('סל מחזור לטיוטה שלא הותנעה, עם שחזור; תכנית פעילה לא עוברת לסל', async () => {
    const p = await mkPlan(await mkMember());
    expect((await api().post(`/api/plans/${p.id}/discard`)).body.status).toBe('DISCARDED');
    expect((await api().get('/api/plans')).body).toHaveLength(0);
    expect((await api().get('/api/plans?status=DISCARDED')).body).toHaveLength(1);
    expect((await api().post(`/api/plans/${p.id}/restore`)).body.status).toBe('DRAFT');
    const active = await startedPlan(await mkMember());
    expect((await api().post(`/api/plans/${active.id}/discard`)).status).toBe(409);
  });

  it('פגישה: חובה סיכום, רשימות שנפתחות בהתערבויות, סוג תביעה ושם גורם; ברירות מחדל פרונטלי ושעה', async () => {
    const p = await startedPlan(await mkMember());
    expect((await meeting(p.id, { interventions: ['INFO_ACCESS'] })).body.error.details.fields.info).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['INFO_ACCESS'], details: { info: ['OTHER_TOPIC'] } })).body.error.details.fields.infoOther).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['THERAPEUTIC_TALK'] })).body.error.details.fields.talk).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['CLAIM'], claimTypes: ['OTHER_CLAIM'] })).body.error.details.fields.claimOther).toBeTruthy();
    expect((await meeting(p.id, { summary: '' })).body.error.details.fields.summary).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['CLAIM'] })).body.error.details.fields.claimTypes).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['EXTERNAL_PARTNER'] })).body.error.details.fields.partnerName).toBeTruthy();
    expect((await meeting(p.id, { interventions: ['EXTERNAL_PARTNER'], partnerName: 'מרכז' })).body.error.details.fields.responseCode).toBeTruthy();
    const ok = await meeting(p.id);
    expect(ok.body.entries[0]).toMatchObject({ format: 'FRONTAL', duration: 'HOUR' });
  });

  it('פגישה לפני התנעה: בלי התערבויות; נושאי הפגישה והצרכים שעלו בוטלו ולא נשמרים', async () => {
    const draft = await mkPlan(await mkMember());
    const ok = await meeting(draft.id, { topics: ['BUILD_PLAN'], interventions: ['CLAIM'], claimTypes: ['GENERAL_DISABILITY'], needCodes: ['WORK_EDUCATION'] });
    expect(ok.status).toBe(201);
    expect(ok.body.entries[0]).toMatchObject({ topics: [], interventions: [], needCodes: [] });
    const started = await startedPlan(await mkMember());
    expect((await meeting(started.id, { topics: ['HOUSING'], needCodes: ['WORK_EDUCATION'] })).body.entries[0]).toMatchObject({ topics: [], needCodes: [] });
  });

  it('מימוש: כל ההתערבויות מצטברות מול ליווי עו"ס בכותרות משנה לפי המסמך, ומול הצרכים אין מימוש', async () => {
    const p = await startedPlan(await mkMember());
    await meeting(p.id, {
      interventions: ['STUDY_GUIDANCE', 'INFO_ACCESS', 'CLAIM', 'COMMITTEE_DOCS', 'DOCUMENTS', 'THERAPEUTIC_TALK'],
      claimTypes: ['GENERAL_DISABILITY', 'ARNONA_DISCOUNT'],
      details: { info: ['NATIONAL_INSURANCE', 'HOUSING', 'EMPLOYMENT'], talk: ['FAMILY'] },
    }).expect(201);
    const real = (await api().get(`/api/plans/${p.id}`)).body.realization;
    const texts = (s: string) => (real.swSections[s] as { text: string }[]).map((x) => x.text).sort();
    expect(texts('STUDIES_WORK')).toEqual(['הכוונה ללימודים', 'הנגשת מידע על זכויות ושירותים: תעסוקה']);
    expect(texts('RIGHTS')).toEqual(['הגשת תביעה: הנחה בארנונה', 'הנגשת מידע על זכויות ושירותים: דיור']);
    expect(texts('REHAB')).toEqual(['איסוף מסמכים לוועדה', 'הגשת תביעה: נכות כללית לביטוח לאומי', 'הנגשת מידע על זכויות ושירותים: ביטוח לאומי']);
    expect(texts('BUREAU')).toEqual(['איסוף מסמכים']);
    expect(texts('TALK')).toEqual(['שיח על קשרים משפחתיים']);
    expect(real.needCounts).toBeUndefined();
    expect(real.byResponse.SW_ACCOMPANIMENT).toEqual([]);
  });

  it('פעילות לא מתועדת: סוג, פירוט בשלושה האחרונים, וחמישי בחצר רק ביום חמישי', async () => {
    const p = await startedPlan(await mkMember());
    const act = (over: Record<string, unknown>) => api().post(`/api/plans/${p.id}/entries`).send({ kind: 'ACTIVITY', date: '2026-12-17', responseCode: 'ACT:DINNER', ...over });
    expect((await act({ responseCode: 'WORKSHOPS' })).body.error.details.fields.responseCode).toBeTruthy();
    expect((await act({ responseCode: 'ACT:VOLUNTEERING' })).body.error.details.fields.summary).toBeTruthy();
    expect((await act({ responseCode: 'ACT:THURSDAY', date: '2026-12-16' })).body.error.details.fields.date).toBeTruthy();
    expect((await act({ responseCode: 'ACT:THURSDAY' })).status).toBe(201); // 17.12.2026 הוא יום חמישי
    expect((await act({})).status).toBe(201); // ארוחת ערב: בלי פירוט
  });

  it('קבלה למחזור אלו לאלו או מלגות מסומנת במימוש התכנית', async () => {
    const m = await mkMember();
    const p = await startedPlan(m);
    const cycle = await prisma.mutualCycle.create({ data: { name: 'מחזור בדיקה', year: 2027 } });
    await prisma.mutualParticipant.create({ data: { cycleId: cycle.id, memberId: m } });
    const real = (await api().get(`/api/plans/${p.id}`)).body.realization;
    expect(real.byResponse.ELU_LAELU).toHaveLength(1);
    expect(real.byResponse.ELU_LAELU[0].text).toContain('מחזור בדיקה');
  });

  it('קישור לגורם חיצוני יוצר הפניה, והסטטוס מתעדכן בפגישה הבאה עד לסגירה', async () => {
    const p = await startedPlan(await mkMember());
    const first = await meeting(p.id, { interventions: ['EXTERNAL_PARTNER'], partnerName: 'מרכז הזדמנות', responseCode: 'REF:MENTORING' });
    expect(first.body.referrals).toHaveLength(1);
    expect(first.body.referrals[0]).toMatchObject({ orgName: 'מרכז הזדמנות', status: 'REFERRED', open: true });
    await meeting(p.id, { interventions: ['EXTERNAL_PARTNER'], partnerName: 'מרכז הזדמנות', responseCode: 'REF:MENTORING' });
    const rid = first.body.referrals[0].id;
    const second = await meeting(p.id, { referralUpdates: [{ id: rid, status: 'STARTED' }] });
    expect(second.body.referrals).toHaveLength(1);
    expect(second.body.referrals[0]).toMatchObject({ status: 'STARTED', open: false });
    expect(second.body.realization.successfulReferrals).toHaveLength(1);
    // מתועד מול סוג המענה שנבחר, גם אם לא תוכנן
    expect(second.body.realization.byResponse['REF:MENTORING']).toHaveLength(2);
    // ליד שם הגורם מוצג סטטוס ההפניה
    expect(second.body.realization.byResponse['REF:MENTORING'][0].text).toContain('מרכז הזדמנות (');
  });

  it('מימוש: נוכחות בפעילות ששייכת למענה משתבצת אוטומטית, ופעילות לא מתועדת מוזנת ידנית', async () => {
    const id = await mkMember();
    const p = await startedPlan(id);
    const w = await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: 'סדנת קריירה', startDate: todayDateOnly(), startTime: '10:00', endTime: '12:00' });
    await api().post(`/api/workshops/${w.body.id}/publish`);
    const reg = await api().post(`/api/workshops/${w.body.id}/registrations`).send({ memberId: id });
    const session = await prisma.workshopSession.findFirstOrThrow({ where: { workshopId: w.body.id } });
    await prisma.attendance.create({ data: { registrationId: reg.body.id, sessionId: session.id, status: 'PRESENT' } });
    await meeting(p.id);
    await meeting(p.id);
    // פעילות בקהילה לא הוגדרה כמענה, אבל נוכחות בה מופיעה במימוש
    const ev = await api().post('/api/workshops').send({ kind: 'EVENT', name: 'אירוע קהילה', startDate: todayDateOnly(), startTime: '10:00', endTime: '12:00' });
    const evReg = await prisma.registration.create({ data: { memberId: id, workshopId: ev.body.id } });
    const evSession = await prisma.workshopSession.findFirstOrThrow({ where: { workshopId: ev.body.id } });
    await prisma.attendance.create({ data: { registrationId: evReg.id, sessionId: evSession.id, status: 'PRESENT' } });
    await api().post(`/api/plans/${p.id}/entries`).send({ kind: 'ACTIVITY', date: todayDateOnly(), responseCode: 'ACT:YARD_ACTIVITY', summary: 'גינון בחצר' }).expect(201);

    const real = (await api().get(`/api/plans/${p.id}`)).body.realization;
    expect(real.byResponse.WORKSHOPS.map((x: { text: string }) => x.text)).toEqual(['סדנת קריירה']);
    expect(real.byResponse.COMMUNITY_EVENTS.map((x: { text: string }) => x.text)).toEqual(['אירוע קהילה']);
    expect(real.activities).toEqual([{ date: todayDateOnly(), type: 'YARD_ACTIVITY', text: 'גינון בחצר' }]);
    expect(real.meetings).toBe(2);
    await prisma.personalPlan.update({ where: { id: p.id }, data: { startedAt: parseDateOnly(addDays(todayDateOnly(), -73)), plannedEndDate: parseDateOnly(addDays(todayDateOnly(), 292)) } });
    expect((await api().get(`/api/plans/${p.id}`)).body.realization.timeline.percent).toBeGreaterThanOrEqual(19);
  });
});

describe('ייעוץ קצר', () => {
  const body = (memberId: number) => ({ memberId, socialWorker: 'אורית לביא', natures: ['RIGHTS'] });

  it('נחסם למי שמשויך לביטוח לאומי או עם תכנית פעילה; ייעוץ פעיל אחד לחבר', async () => {
    const withPlan = await mkMember();
    await startedPlan(withPlan);
    const blocked = await api().post('/api/consultations').send(body(withPlan));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('CONSULTATION_BLOCKED');
    const free = await mkMember();
    expect((await api().post('/api/consultations').send(body(free))).status).toBe(201);
    expect((await api().post('/api/consultations').send(body(free))).body.error.code).toBe('CONSULTATION_EXISTS');
    expect((await api().get(`/api/members/${withPlan}/care`)).body.consultationBlocked).toBeTruthy();
  });

  it('תיעוד, הפניה, וסיום; אחרי סיום אין תיעוד', async () => {
    const c = (await api().post('/api/consultations').send(body(await mkMember()))).body;
    const entry = await api().post(`/api/consultations/${c.id}/entries`).send({ kind: 'MEETING', date: todayDateOnly(), summary: 'ייעוץ ראשון' });
    expect(entry.body.meetings).toBe(1);
    expect((await api().post(`/api/consultations/${c.id}/entries`).send({ kind: 'ACTIVITY', date: todayDateOnly(), summary: 'x', responseCode: 'WORKSHOPS' })).status).toBe(400);
    const ref = await api().post(`/api/consultations/${c.id}/referrals`).send({ orgName: 'עירייה' });
    await api().put(`/api/care-referrals/${ref.body.referrals[0].id}`).send({ status: 'WAITLIST' });
    expect((await api().get(`/api/consultations/${c.id}`)).body.referrals[0]).toMatchObject({ status: 'WAITLIST', open: true });
    expect((await api().post(`/api/consultations/${c.id}/finish`).send({ notes: 'הסתיים' })).body.status).toBe('FINISHED');
    expect((await api().post(`/api/consultations/${c.id}/entries`).send({ kind: 'CALL', date: todayDateOnly(), summary: 'x' })).status).toBe(409);
  });

  it('אפשר לפתוח מפנייה, והדבר מתועד בהיסטוריית הפנייה', async () => {
    const memberId = await mkMember();
    const r = (await api().post('/api/service-requests').send({ memberId, type: 'SUPPORT', subject: 'צריך ייעוץ' })).body;
    expect((await api().post('/api/consultations').send({ ...body(memberId), requestId: r.id })).status).toBe(201);
    const events = (await api().get(`/api/service-requests/${r.id}/events`)).body;
    expect(events.some((e: { type: string }) => e.type === 'PROCESS_OPENED')).toBe(true);
  });
});

describe('ארכיון ליווי עו"ס הקודם', () => {
  it('קריאה בלבד: יצירה ועדכון חסומים', async () => {
    const memberId = await mkMember();
    const created = await api().post('/api/social-work/processes').send({ memberId, kinds: ['SUPPORT'] });
    expect(created.status).toBe(410);
    expect(created.body.error.code).toBe('ARCHIVED');
    expect((await api().get('/api/social-work/processes')).status).toBe(200);
  });
});

describe('נעילת בניית התכנית אחרי ההתנעה', () => {
  it('אחרי שהתכנית הותנעה אי אפשר לערוך את בנייתה, ותיעוד פגישות ממשיך לעבוד', async () => {
    const m = await mkMember();
    const p = await startedPlan(m);
    const r = await api().put(`/api/plans/${p.id}`).send({ background: 'רקע חדש' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PLAN_LOCKED');
    const e = await meeting(p.id);
    expect(e.status).toBe(201);
  });
});
