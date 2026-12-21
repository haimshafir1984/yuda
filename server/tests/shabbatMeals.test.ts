import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** סעודות שבת: סוג אירוע נפרד, הזמנות בגלים, אישור בקישור אישי, רשימה סופית וסימון נוכחות */
const app = createApp();
const api = () => request(app);
const d = (s: string) => parseDateOnly(s);
let n = 0;
const FUTURE = '2030-01-04';

beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); await ensureDefaultTemplates(); n = 0; });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const member = (data: object = {}) => {
  n += 1;
  return prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: `050-000${String(n).padStart(4, '0')}`, phoneNormalized: `050000${String(n).padStart(4, '0')}`, joinDate: d('2026-01-01'), ...data } });
};
const meal = async (body: object = {}) => (await api().post('/api/shabbat-meals').send({ date: FUTURE, ...body }).expect(201)).body;
const invite = (id: number, memberIds: number[]) => api().post(`/api/shabbat-meals/${id}/invitations`).send({ memberIds });
const detail = async (id: number) => (await api().get(`/api/shabbat-meals/${id}`).expect(200)).body;
const tokenOf = async (mealId: number, memberId: number) => (await prisma.shabbatInvitation.findFirstOrThrow({ where: { mealId, memberId } })).token;

describe('הקמת סעודה', () => {
  it('ברירות מחדל: נוסח ההזמנה ותוקף של יומיים', async () => {
    const meta = (await api().get('/api/shabbat-meals/meta').expect(200)).body;
    expect(meta.defaultResponseDays).toBe(2);
    expect(meta.defaultText).toContain('{{קישור}}');
    const m = await meal();
    expect(m.responseDays).toBe(2);
    expect(m.status).toBe('PLANNED');
  });

  it('אפשר לערוך נוסח ותוקף, ותאריך לא תקין נדחה', async () => {
    const m = await meal({ invitationText: 'שבת שלום {{שם}}, אשרו: {{קישור}}', responseDays: 3 });
    expect(m.invitationText).toContain('שבת שלום');
    expect(m.responseDays).toBe(3);
    await api().post('/api/shabbat-meals').send({ date: 'לא-תאריך' }).expect(400);
    const upd = (await api().put(`/api/shabbat-meals/${m.id}`).send({ responseDays: 1, expensesAmount: 450, expensesNote: 'קניות' }).expect(200)).body;
    expect(upd.responseDays).toBe(1);
    expect(upd.expensesAmount).toBe(450);
  });

  it('הרשימה מציגה ספירות לכל סעודה', async () => {
    const m = await meal();
    const a = await member(); const b = await member();
    await invite(m.id, [a.id, b.id]).expect(200);
    await api().post(`/api/shabbat-meals/${m.id}/cancel`).expect(200);
    const list = (await api().get('/api/shabbat-meals').expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: m.id, invited: 2, confirmed: 0, status: 'CANCELLED' });
  });
});

describe('הזמנות בגלים', () => {
  it('שולח הודעה עם קישור אישי לכל מוזמן, ובגל שני מוסיף רק חדשים', async () => {
    const m = await meal();
    const a = await member(); const b = await member(); const c = await member();
    const r1 = (await invite(m.id, [a.id, b.id]).expect(200)).body;
    expect(r1.invited).toBe(2);
    const msgs = await prisma.outboxMessage.findMany({ where: { templateKey: 'shabbat.invitation' } });
    expect(msgs).toHaveLength(2);
    const tok = await tokenOf(m.id, a.id);
    expect(msgs.find((x) => x.memberId === a.id)!.body).toContain(`/shabbat/${tok}`);
    // גל שני: a כבר הוזמן ולא יוזמן שוב
    const r2 = (await invite(m.id, [a.id, c.id]).expect(200)).body;
    expect(r2.invited).toBe(1);
    expect(r2.skipped).toEqual([{ memberId: a.id, reason: 'ALREADY_INVITED' }]);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'shabbat.invitation' } })).toBe(3);
  });

  it('נוסח מותאם לסעודה מחליף את ברירת המחדל', async () => {
    const m = await meal({ invitationText: 'שבת שלום {{שם}}! לאישור: {{קישור}}' });
    const a = await member({ firstName: 'דנה' });
    await invite(m.id, [a.id]).expect(200);
    const body = (await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'shabbat.invitation' } })).body;
    expect(body).toContain('שבת שלום דנה!');
    expect(body).toContain('/shabbat/');
  });

  it('לא מזמינים חבר שאינו פעיל, חבר שלא קיים או סעודה שבוטלה', async () => {
    const m = await meal();
    const gone = await member({ status: 'REMOVED_PERMANENT' });
    const ok = await member();
    const r = (await invite(m.id, [gone.id, ok.id, 999999]).expect(200)).body;
    expect(r.invited).toBe(1);
    expect(r.skipped).toEqual(expect.arrayContaining([{ memberId: gone.id, reason: 'NOT_ACTIVE' }, { memberId: 999999, reason: 'NOT_FOUND' }]));
    await api().post(`/api/shabbat-meals/${m.id}/cancel`).expect(200);
    await invite(m.id, [ok.id]).expect(409);
  });

  it('הזמנה שפג תוקפה אפשר לחדש', async () => {
    const m = await meal();
    const a = await member();
    await invite(m.id, [a.id]).expect(200);
    await prisma.shabbatInvitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = (await invite(m.id, [a.id]).expect(200)).body;
    expect(r.invited).toBe(1);
    const row = (await detail(m.id)).invitations[0];
    expect(row.status).toBe('INVITED');
  });
});

describe('אישור מהקישור האישי', () => {
  it('אישור ודחייה נרשמים ברשימה הסופית', async () => {
    const m = await meal();
    const a = await member(); const b = await member();
    await invite(m.id, [a.id, b.id]).expect(200);
    const info = (await api().get(`/api/public/shabbat/${await tokenOf(m.id, a.id)}`).expect(200)).body;
    expect(info).toMatchObject({ firstName: a.firstName, state: 'OPEN', answer: null });
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, a.id)}/confirm`).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, b.id)}/decline`).expect(200);
    const dt = await detail(m.id);
    expect(dt.invitations.find((r: { memberId: number }) => r.memberId === a.id).status).toBe('CONFIRMED');
    expect(dt.invitations.find((r: { memberId: number }) => r.memberId === b.id).status).toBe('DECLINED');
    expect(dt.finalList.map((r: { memberId: number }) => r.memberId)).toEqual([a.id]);
    expect(dt.counts).toMatchObject({ invited: 2, confirmed: 1, declined: 1, ignored: 0, pending: 0 });
  });

  it('אחרי יומיים אי אפשר לאשר, ומוצג שפג התוקף', async () => {
    const m = await meal();
    const a = await member();
    await invite(m.id, [a.id]).expect(200);
    await prisma.shabbatInvitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const tok = await tokenOf(m.id, a.id);
    expect((await api().get(`/api/public/shabbat/${tok}`).expect(200)).body.state).toBe('EXPIRED');
    const res = await api().post(`/api/public/shabbat/${tok}/confirm`).expect(409);
    expect(res.body.error.message).toContain('אי אפשר');
    const dt = await detail(m.id);
    expect(dt.invitations[0].status).toBe('EXPIRED');
    expect(dt.counts).toMatchObject({ ignored: 1, confirmed: 0 });
  });

  it('אי אפשר לאשר סעודה שבוטלה, וקישור לא קיים נדחה', async () => {
    const m = await meal();
    const a = await member();
    await invite(m.id, [a.id]).expect(200);
    const tok = await tokenOf(m.id, a.id);
    await api().post(`/api/shabbat-meals/${m.id}/cancel`).expect(200);
    expect((await api().get(`/api/public/shabbat/${tok}`).expect(200)).body.state).toBe('CANCELLED');
    await api().post(`/api/public/shabbat/${tok}/confirm`).expect(409);
    await api().get('/api/public/shabbat/no-such-token').expect(404);
  });

  it('אפשר לשנות תשובה לפני תום התוקף', async () => {
    const m = await meal();
    const a = await member();
    await invite(m.id, [a.id]).expect(200);
    const tok = await tokenOf(m.id, a.id);
    await api().post(`/api/public/shabbat/${tok}/decline`).expect(200);
    await api().post(`/api/public/shabbat/${tok}/confirm`).expect(200);
    expect((await detail(m.id)).invitations[0].status).toBe('CONFIRMED');
  });

  it('המקום שהתפנה מאפשר להזמין עוד חברים אחרי דחייה', async () => {
    const m = await meal();
    const a = await member(); const b = await member();
    await invite(m.id, [a.id]).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, a.id)}/decline`).expect(200);
    const cand = (await api().get(`/api/shabbat-meals/${m.id}/candidates`).expect(200)).body;
    expect(cand.map((c: { memberId: number }) => c.memberId)).toEqual([b.id]);
  });
});

describe('אחרי הסעודה', () => {
  it('מסמנים מי הגיע מבין המוזמנים, והסעודה נחשבת כשהתקיימה', async () => {
    const m = await meal();
    const a = await member(); const b = await member();
    await invite(m.id, [a.id, b.id]).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, a.id)}/confirm`).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, b.id)}/confirm`).expect(200);
    const r = (await api().put(`/api/shabbat-meals/${m.id}/attendance`).send({ attendedMemberIds: [a.id] }).expect(200)).body;
    expect(r.status).toBe('HELD');
    expect(r.counts.attended).toBe(1);
    expect(r.invitations.find((x: { memberId: number }) => x.memberId === a.id).attended).toBe(true);
    expect(r.invitations.find((x: { memberId: number }) => x.memberId === b.id).attended).toBe(false);
  });

  it('מי שאינו מוזמן לא נספר כמשתתף', async () => {
    const m = await meal();
    const a = await member(); const stranger = await member();
    await invite(m.id, [a.id]).expect(200);
    await api().put(`/api/shabbat-meals/${m.id}/attendance`).send({ attendedMemberIds: [stranger.id] }).expect(400);
  });
});

describe('כרטיס חבר: כלי עזר להזמנות', () => {
  it('הזמן מההזמנה האחרונה, מספר הזמנות ומדד יחסי לוותק', async () => {
    const a = await member({ joinDate: d('2026-01-01') });
    const never = (await api().get(`/api/members/${a.id}/shabbat`).expect(200)).body;
    expect(never).toMatchObject({ invitedCount: 0, attendedCount: 0, lastInvitedAt: null, daysSinceLastInvite: null, index: 0 });
    const m1 = await meal({ date: '2030-01-04' }); const m2 = await meal({ date: '2030-01-11' });
    await invite(m1.id, [a.id]).expect(200);
    await invite(m2.id, [a.id]).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m1.id, a.id)}/confirm`).expect(200);
    await api().put(`/api/shabbat-meals/${m1.id}/attendance`).send({ attendedMemberIds: [a.id] }).expect(200);
    const s = (await api().get(`/api/members/${a.id}/shabbat`).expect(200)).body;
    expect(s.invitedCount).toBe(2);
    expect(s.attendedCount).toBe(1);
    expect(s.daysSinceLastInvite).toBe(0);
    expect(s.index).toBeGreaterThan(0);
    // הסעודה שסומנה נוכחות בה כבר התקיימה, ולכן עברה להיסטוריה
    expect(s.upcoming.map((u: { mealId: number }) => u.mealId)).toEqual([m2.id]);
    expect(s.history).toEqual([expect.objectContaining({ mealId: m1.id, attended: true })]);
  });

  it('רשימת הבחירה כוללת את המדד, כך שאפשר למיין לפיו', async () => {
    const m = await meal();
    const often = await member({ joinDate: d('2026-06-01') });
    const rare = await member({ joinDate: d('2026-06-01') });
    const past = await prisma.shabbatMeal.create({ data: { date: d('2026-06-05') } });
    await prisma.shabbatInvitation.create({ data: { mealId: past.id, memberId: often.id, token: 'tok-old', expiresAt: d('2026-06-07') } });
    const cand = (await api().get(`/api/shabbat-meals/${m.id}/candidates`).expect(200)).body;
    const byId = (id: number) => cand.find((c: { memberId: number }) => c.memberId === id);
    expect(byId(often.id).invitedCount).toBe(1);
    expect(byId(rare.id).invitedCount).toBe(0);
    expect(byId(often.id).index).toBeGreaterThan(byId(rare.id).index);
  });

  it('חריגות: ביטל הרשמה, או אישר ולא הגיע', async () => {
    const m = await meal({ date: '2030-01-04' });
    const a = await member(); const b = await member(); const c = await member();
    await invite(m.id, [a.id, b.id, c.id]).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, a.id)}/confirm`).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, a.id)}/decline`).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, b.id)}/confirm`).expect(200);
    await api().post(`/api/public/shabbat/${await tokenOf(m.id, c.id)}/decline`).expect(200); // סירוב בלי אישור קודם אינו חריגה
    await api().put(`/api/shabbat-meals/${m.id}/attendance`).send({ attendedMemberIds: [] }).expect(200);
    const ea = (await api().get(`/api/members/${a.id}/exceptions`).expect(200)).body;
    const eb = (await api().get(`/api/members/${b.id}/exceptions`).expect(200)).body;
    expect(ea.map((e: { type: string }) => e.type)).toContain('SHABBAT_DECLINED');
    expect(eb.map((e: { type: string }) => e.type)).toContain('SHABBAT_NO_SHOW');
    expect((await api().get(`/api/members/${c.id}/exceptions`).expect(200)).body).toEqual([]);
  });
});

describe('הרשאות', () => {
  it('אחות לא רואה סעודות, מנהלת כספים רק צופה, ומי שמנהל סדנאות יוצר', async () => {
    process.env.AUTH_DISABLED = '0';
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const as = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    await api().get('/api/shabbat-meals').set(as('NURSE')).expect(403);
    await api().get('/api/shabbat-meals').set(as('FINANCE_MANAGER')).expect(200);
    await api().post('/api/shabbat-meals').set(as('FINANCE_MANAGER')).send({ date: FUTURE }).expect(403);
    await api().post('/api/shabbat-meals').set(as('LEAD_SOCIAL_WORKER')).send({ date: FUTURE }).expect(403);
    await api().post('/api/shabbat-meals').set(as('WORKSHOP_MANAGER')).send({ date: FUTURE }).expect(201);
  });

  it('הדף הציבורי פתוח בלי כניסה', async () => {
    process.env.AUTH_DISABLED = '0';
    await api().get('/api/public/shabbat/no-such-token').expect(404);
  });
});

describe('ניהול נוסח ברירת המחדל וצפייה בהזמנה', () => {
  it('נוסח ברירת המחדל נשמר בהגדרות ומוצג בסעודה חדשה; נוסח ריק נדחה', async () => {
    const saved = (await api().put('/api/shabbat-meals/meta').send({ defaultText: 'שבת שלום {{שם}}, {{תאריך}}: {{קישור}}' }).expect(200)).body;
    expect(saved.defaultText).toContain('שבת שלום');
    expect((await api().get('/api/shabbat-meals/meta').expect(200)).body.defaultText).toBe(saved.defaultText);
    await api().put('/api/shabbat-meals/meta').send({ defaultText: '  ' }).expect(400);
  });

  it('אפשר לראות את ההזמנה כפי שנשלחה, עם הקישור האישי', async () => {
    const a = await member();
    const m = await meal();
    await invite(m.id, [a.id]).expect(200);
    const inv = await prisma.shabbatInvitation.findFirstOrThrow({ where: { mealId: m.id, memberId: a.id } });
    const v = (await api().get(`/api/shabbat-meals/invitations/${inv.id}/message`).expect(200)).body;
    expect(v.link).toContain(inv.token);
    expect(v.message.body).toContain(inv.token);
    expect(v.message.body).toContain(a.firstName);
    await api().get('/api/shabbat-meals/invitations/999999/message').expect(404);
  });
});
