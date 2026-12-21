import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;

const mkMember = async (phone?: string) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'נועה', lastName: `שאלון${seq}`, phone: phone ?? `054-70000${String(seq).padStart(2, '0')}` });
  expect(r.status).toBe(201);
  return r.body as { id: number; phone: string };
};

/** אירוע עם מפגש אחד, והרשמות עם נוכחות */
const mkEvent = async (marks: { memberId: number; attended: boolean }[]) => {
  const w = await prisma.workshop.create({ data: { kind: 'EVENT', name: 'ערב פתיחה', format: 'SINGLE', status: 'FINISHED', activityType: 'SOCIAL', isSocial: true, socialType: 'GENERAL' } });
  const s = await prisma.workshopSession.create({ data: { workshopId: w.id, date: parseDateOnly(addDays(todayDateOnly(), -1)) } });
  for (const m of marks) {
    const reg = await prisma.registration.create({ data: { memberId: m.memberId, workshopId: w.id } });
    await prisma.attendance.create({ data: { registrationId: reg.id, sessionId: s.id, status: m.attended ? 'PRESENT' : 'ABSENT' } });
  }
  return w.id;
};

const items = () => [
  { type: 'HEADING', text: 'חלק ראשון' },
  { type: 'RADIO', text: 'האם נהנית?', required: true, options: ['כן', 'לא'] },
  { type: 'LONG', text: 'מה לא עבד?', required: true, showIf: { index: 1, value: 'לא' } },
  { type: 'PAGE_BREAK' },
  { type: 'NUMBER', text: 'דירוג כללי', required: true, maxRating: 10 },
  { type: 'CHECKBOX', text: 'מה תרצו עוד?', options: ['מוזיקה', 'טיולים'] },
];
const mkForm = async (over: Record<string, unknown> = {}) => {
  const r = await api().post('/api/forms').send({ kind: 'SURVEY', name: 'רעיונות לשנה הבאה', items: items(), ...over });
  expect(r.status).toBe(201);
  return r.body;
};
const distribute = async (id: number) => {
  const r = await api().post(`/api/forms/${id}/distribute`);
  expect(r.status).toBe(200);
  return r.body;
};
const answers = (form: { items: { id: number; text: string }[] }, map: Record<string, unknown>) =>
  Object.entries(map).map(([text, value]) => ({ itemId: form.items.find((i) => i.text === text)!.id, value }));

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
});

describe('טיוטה, הפצה ונעילה', () => {
  it('טיוטה ניתנת לעריכה; אחרי הפצה היא נעולה ומקבלים קישור', async () => {
    const f = await mkForm();
    expect(f).toMatchObject({ status: 'DRAFT', token: null });
    expect((await api().put(`/api/forms/${f.id}`).send({ kind: 'SURVEY', name: 'שם חדש', items: items() })).body.name).toBe('שם חדש');
    const open = await distribute(f.id);
    expect(open.status).toBe('OPEN');
    expect(open.token).toMatch(/^[\w-]{20,}$/);
    const edit = await api().put(`/api/forms/${f.id}`).send({ kind: 'SURVEY', name: 'אסור', items: items() });
    expect(edit.status).toBe(409);
    expect((await api().post(`/api/forms/${f.id}/close`)).body.status).toBe('CLOSED');
  });

  it('אי אפשר להפיץ בלי שאלות, ושאלה מותנית חייבת להיות תלויה בבחירה קודמת', async () => {
    const empty = await mkForm({ items: [{ type: 'HEADING', text: 'כותרת' }] });
    expect((await api().post(`/api/forms/${empty.id}/distribute`)).body.error.code).toBe('NO_QUESTIONS');
    const bad = await api().post('/api/forms').send({ kind: 'SURVEY', name: 'x', items: [{ type: 'SHORT', text: 'א' }, { type: 'SHORT', text: 'ב', showIf: { index: 0, value: 'כן' } }] });
    expect(bad.status).toBe(400);
    const oneOption = await api().post('/api/forms').send({ kind: 'SURVEY', name: 'x', items: [{ type: 'RADIO', text: 'א', options: ['רק אחת'] }] });
    expect(oneOption.status).toBe(400);
  });

  it('אחרי תאריך הסגירה הטופס סגור לתגובות', async () => {
    const f = await distribute((await mkForm({ closeDate: todayDateOnly() })).id);
    expect(f.status).toBe('OPEN');
    await prisma.form.update({ where: { id: f.id }, data: { closeDate: addDays(todayDateOnly(), -1) } });
    expect((await api().get(`/api/forms/${f.id}`)).body.status).toBe('CLOSED');
    const m = await mkMember();
    expect((await api().post(`/api/public/forms/${f.token}/open`).send({ phone: m.phone })).body.error.code).toBe('FORM_CLOSED');
  });
});

describe('מענה ציבורי', () => {
  it('מזדהים בטלפון, שאלה מותנית נדרשת רק כשהוצגה, ומענה שני נחסם', async () => {
    const f = await distribute((await mkForm()).id);
    const m = await mkMember('054-7123456');
    const url = `/api/public/forms/${f.token}`;
    expect((await api().post(`${url}/open`).send({ phone: '050-0000000' })).body.error.code).toBe('UNKNOWN_PHONE');
    const opened = await api().post(`${url}/open`).send({ phone: '0547123456' });
    expect(opened.status).toBe(200);
    expect(opened.body.items).toHaveLength(6);

    const missing = await api().post(`${url}/submit`).send({ phone: m.phone, answers: answers(f, { 'האם נהנית?': 'לא', 'דירוג כללי': 3 }) });
    expect(missing.status).toBe(400); // השאלה המותנית הוצגה והיא חובה

    const tooHigh = await api().post(`${url}/submit`).send({ phone: m.phone, answers: answers(f, { 'האם נהנית?': 'כן', 'דירוג כללי': 11 }) });
    expect(tooHigh.status).toBe(400);

    // בחר "כן": השאלה המותנית לא נדרשת, ותשובה שנשלחה אליה לא נשמרת
    const ok = await api().post(`${url}/submit`).send({ phone: m.phone, answers: answers(f, { 'האם נהנית?': 'כן', 'מה לא עבד?': 'לא רלוונטי', 'דירוג כללי': 8, 'מה תרצו עוד?': ['מוזיקה'] }) });
    expect(ok.status).toBe(201);
    expect(await prisma.formAnswer.count()).toBe(3);

    const again = await api().post(`${url}/open`).send({ phone: m.phone });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe('כבר מילאת שאלון זה, תודה!');

    const res = (await api().get(`/api/forms/${f.id}/results`)).body;
    expect(res.byMember).toHaveLength(1);
    expect(res.byQuestion.find((q: { text: string }) => q.text === 'דירוג כללי')).toMatchObject({ average: 8, answered: 1 });
    expect(res.byQuestion.find((q: { text: string }) => q.text === 'האם נהנית?').counts).toEqual({ כן: 1, לא: 0 });
  });
});

describe('משובים', () => {
  it('חייב אירוע, ורק מי שנכח יכול לענות; אחוז המענה לפי הנוכחים', async () => {
    expect((await api().post('/api/forms').send({ kind: 'FEEDBACK', name: 'משוב', items: items() })).status).toBe(400);
    const came = await mkMember();
    const also = await mkMember();
    const missed = await mkMember();
    const workshopId = await mkEvent([{ memberId: came.id, attended: true }, { memberId: also.id, attended: true }, { memberId: missed.id, attended: false }]);
    const f = await distribute((await mkForm({ kind: 'FEEDBACK', workshopId })).id);
    const url = `/api/public/forms/${f.token}`;
    expect((await api().post(`${url}/open`).send({ phone: missed.phone })).body.error.code).toBe('NOT_PARTICIPANT');
    await api().post(`${url}/submit`).send({ phone: came.phone, answers: answers(f, { 'האם נהנית?': 'כן', 'דירוג כללי': 9 }) });
    expect((await api().get(`/api/forms/${f.id}`)).body).toMatchObject({ responses: 1, eligible: 2, responsePercent: 50 });
    expect((await api().put(`/api/forms/${f.id}/link`).send({ workshopId: null })).status).toBe(409);
  });

  it('שאלה מהמאגר: הנוסח לא משתנה, שם האירוע מוחלף, יש השוואה, ואי אפשר למחוק אחרי תשובות', async () => {
    const q = (await api().post('/api/bank-questions').send({ category: 'כללי', text: 'עד כמה היית מרוצה מ-{שם_האירוע}?', type: 'VERBAL' })).body;
    const m = await mkMember();
    const workshopId = await mkEvent([{ memberId: m.id, attended: true }]);
    const f = await mkForm({ kind: 'FEEDBACK', workshopId, items: [{ type: 'SHORT', text: 'ניסוח אחר', bankQuestionId: q.id, required: true }] });
    expect(f.items[0]).toMatchObject({ type: 'VERBAL', text: 'עד כמה היית מרוצה מ-ערב פתיחה?', template: 'עד כמה היית מרוצה מ-{שם_האירוע}?' });
    expect(f.items[0].options).toHaveLength(4);
    const open = await distribute(f.id);
    await api().post(`/api/public/forms/${open.token}/submit`).send({ phone: m.phone, answers: [{ itemId: open.items[0].id, value: 'מרוצה' }] });

    const cmp = (await api().get(`/api/bank-questions/${q.id}/compare`)).body;
    expect(cmp.forms).toHaveLength(1);
    expect(cmp.forms[0].counts['מרוצה']).toBe(1);
    expect((await api().get(`/api/bank-questions/${q.id}/compare?formIds=999999`)).body.forms).toHaveLength(0);
    expect((await api().delete(`/api/bank-questions/${q.id}`)).body.error.code).toBe('HAS_ANSWERS');

    // מאגר השאלות למשובים בלבד
    expect((await api().post('/api/forms').send({ kind: 'SURVEY', name: 'x', items: [{ type: 'VERBAL', text: '', bankQuestionId: q.id }] })).status).toBe(400);
    // העתקת משוב: אותן שאלות, כטיוטה
    const other = await mkEvent([]);
    const copied = await api().post(`/api/forms/${f.id}/copy`).send({ name: 'משוב לאירוע נוסף', workshopId: other });
    expect(copied.status).toBe(201);
    expect(copied.body).toMatchObject({ status: 'DRAFT', copiedFromId: f.id, responses: 0 });
    expect(copied.body.items[0].bankQuestionId).toBe(q.id);
  });
});

describe('הרשאות', () => {
  afterAll(() => { process.env.AUTH_DISABLED = '1'; });

  it('כל איש צוות יוצר טיוטה; הפצה ותוצאות לבעלי ניהול וליוצר; שת"פים לצוות סוציאלי בלבד', async () => {
    await ensureDefaultUsers();
    process.env.AUTH_DISABLED = '0';
    const users = await prisma.appUser.findMany();
    const by = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    const draft = await api().post('/api/forms').set(by('NURSE')).send({ kind: 'SURVEY', name: 'של האחות', items: items() });
    expect(draft.status).toBe(201);
    expect((await api().post(`/api/forms/${draft.body.id}/distribute`).set(by('NURSE'))).status).toBe(403);
    expect((await api().post(`/api/forms/${draft.body.id}/distribute`).set(by('WORKSHOP_MANAGER'))).status).toBe(200);
    expect((await api().get(`/api/forms/${draft.body.id}/results`).set(by('NURSE'))).status).toBe(200); // היוצרת
    expect((await api().get(`/api/forms/${draft.body.id}/results`).set(by('MEDIATOR'))).status).toBe(403);

    for (const role of ['GENERAL_MANAGER', 'NURSE', 'WORKSHOP_MANAGER']) expect((await api().get('/api/partnerships').set(by(role))).status).toBe(403);
    expect((await api().get('/api/partnerships').set(by('SOCIAL_WORKER'))).status).toBe(200);
  });
});

describe('שת"פים ואירועים סוציאליים', () => {
  it('פרטי פגישה נשמרים רק כשהשת"פ נוצר בפגישה', async () => {
    const base = { name: 'מרכז סיוע', createdByName: 'אורית לביא', method: 'MEETING', meetingPlace: 'במשרד', meetingSummary: 'סוכם להמשיך', contacts: [{ name: 'רן', role: 'מנהל', phone: '050-1111111', email: '' }] };
    const created = await api().post('/api/partnerships').send(base);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ meetingPlace: 'במשרד', createdDate: todayDateOnly() });
    const phone = await api().put(`/api/partnerships/${created.body.id}`).send({ ...base, method: 'PHONE', contacts: [] });
    expect(phone.body).toMatchObject({ meetingPlace: null, meetingSummary: null, contacts: [] });
    expect((await api().post('/api/partnerships').send({ ...base, name: '' })).status).toBe(400);
  });

  it('ריכוז האירועים הסוציאליים כולל רק פעילויות מסוג סוציאלי', async () => {
    await mkEvent([]);
    await prisma.workshop.create({ data: { kind: 'EVENT', name: 'רגיל', format: 'SINGLE' } });
    const list = (await api().get('/api/social-events')).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'ערב פתיחה', socialType: 'GENERAL', sessions: 1 });
  });
});

describe('דירוג מילולי והודעת סגירה', () => {
  it('יוצר הטופס מגדיר את אפשרויות הדירוג; בלי הגדרה ברירת המחדל', async () => {
    const f = await mkForm({ items: [{ type: 'VERBAL', text: 'איך היה?', options: ['מעולה', 'סביר', 'גרוע'] }, { type: 'VERBAL', text: 'ועוד?' }] });
    expect(f.items[0].options).toEqual(['מעולה', 'סביר', 'גרוע']);
    expect(f.items[1].options).toEqual(['מרוצה מאוד', 'מרוצה', 'מרוצה חלקית', 'לא מרוצה']);
    await api().post('/api/forms').send({ kind: 'SURVEY', name: 'x', items: [{ type: 'VERBAL', text: 'a', options: ['רק אחת'] }] }).expect(400);
  });

  it('בטופס שנסגר ידנית הדף הציבורי מציג את תאריך הסגירה', async () => {
    const f = await mkForm();
    const d = await distribute(f.id);
    expect((await api().get(`/api/public/forms/${d.token}`)).body.closedOn).toBeNull();
    await api().post(`/api/forms/${f.id}/close`).expect(200);
    expect((await api().get(`/api/public/forms/${d.token}`)).body).toMatchObject({ open: false, closedOn: todayDateOnly() });
  });
});

describe('קישור לתכנית והפצה דרך המערכת', () => {
  const series = async (attendedMemberId: number, absentMemberId: number) => {
    const s = await prisma.studySeries.create({ data: { name: 'סדרה בדויה', year: 2027, season: 'WINTER', status: 'OPEN' } });
    const sess = await prisma.studySeriesSession.create({ data: { seriesId: s.id, date: addDays(todayDateOnly(), -3), held: true } });
    const a = await prisma.studySeriesRegistration.create({ data: { seriesId: s.id, memberId: attendedMemberId, status: 'APPROVED' } });
    await prisma.studySeriesRegistration.create({ data: { seriesId: s.id, memberId: absentMemberId, status: 'APPROVED' } });
    await prisma.studySeriesAttendance.create({ data: { sessionId: sess.id, registrationId: a.id } });
    return s.id;
  };

  it('משוב מקושר לסדרת צא ולמד: רק מי שנכח רשאי לענות, ואפשר לראות את התכנית ברשימה', async () => {
    const here = await mkMember();
    const away = await mkMember();
    const sid = await series(here.id, away.id);
    const f = await mkForm({ kind: 'FEEDBACK', programType: 'STUDY_SERIES', programId: sid, items: [{ type: 'LONG', text: 'מה {שם_האירוע}?' }] });
    expect(f).toMatchObject({ workshopId: null, program: { type: 'STUDY_SERIES', id: sid }, eligible: 1 });
    expect(f.workshopName).toBe('סדרה בדויה');
    const d = await distribute(f.id);
    expect((await api().post(`/api/public/forms/${d.token}/open`).send({ phone: away.phone })).status).toBe(403);
    expect((await api().post(`/api/public/forms/${d.token}/open`).send({ phone: here.phone })).status).toBe(200);
    const meta = (await api().get('/api/forms-meta')).body;
    expect(meta.programs.find((p: { key: string }) => p.key === `STUDY_SERIES:${sid}`)).toMatchObject({ typeLabel: 'סדרת צא ולמד' });
    await api().post('/api/forms').send({ kind: 'FEEDBACK', name: 'x', programType: 'MUTUAL_CYCLE', programId: 99999, items: [] }).expect(400);
  });

  it('הפצה: נמענים לפי הבחירה, בלי מי שכבר ענה, וההודעה נכנסת לתיבת היוצאות עם הקישור', async () => {
    const a = await mkMember();
    const b = await mkMember();
    const c = await mkMember();
    const sid = await series(a.id, b.id);
    const f = await mkForm({ programType: 'STUDY_SERIES', programId: sid });
    await api().post(`/api/forms/${f.id}/send`).send({ audiences: ['PROGRAM'], message: 'שלום' }).expect(409); // עוד לא הופץ
    const d = await distribute(f.id);
    await api().post(`/api/forms/${f.id}/send`).send({ audiences: ['PROGRAM'], message: '' }).expect(400);
    await api().post(`/api/forms/${f.id}/send`).send({ audiences: [], message: 'שלום' }).expect(400);
    await prisma.formResponse.create({ data: { formId: f.id, memberId: a.id } });
    const r = (await api().post(`/api/forms/${f.id}/send`).send({ audiences: ['PROGRAM'], message: 'נשמח שתמלאו' })).body;
    expect(r).toMatchObject({ recipients: 1, alreadyAnswered: 1 });
    const out = await prisma.outboxMessage.findMany({ where: { relatedType: 'FORM', relatedId: f.id } });
    expect(out).toHaveLength(1);
    expect(out[0].memberId).toBe(b.id);
    expect(out[0].body).toContain('נשמח שתמלאו');
    expect(out[0].body).toContain(`/form/${d.token}`);
    // כל החברים הפעילים כולל מי שאינו בתכנית
    const all = (await api().post(`/api/forms/${f.id}/send`).send({ audiences: ['ACTIVE'], message: 'שלום {{קישור}}' })).body;
    expect(all.recipients).toBeGreaterThanOrEqual(2);
    expect(c.id).toBeTruthy();
  });
});
