import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** צא ולמד: מועדון, סדרות עם אישור ידני, והצבעות. בלי נקודות ושוברים */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1/study';
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; delete process.env.SITE_API_KEY; await resetDb(); await ensureDefaultTemplates(); n = 0; });

const member = (data: object = {}) => {
  n += 1;
  const digits = `052000${String(n).padStart(4, '0')}`;
  return prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: digits, phoneNormalized: digits, joinDate: parseDateOnly('2024-01-01'), birthYear: 1998, ...data } });
};
const clubMember = async (data: object = {}) => {
  const m = await member(data);
  await prisma.studyClubMember.create({ data: { memberId: m.id, joinedAt: '2026-01-01' } });
  return m;
};
const outbox = (memberId: number) => prisma.outboxMessage.findMany({ where: { memberId }, orderBy: { id: 'asc' } });
const club = async () => (await api().get('/api/study/club').expect(200)).body;
async function series(body: object = {}, open = true) {
  const s = (await api().post('/api/study/series').send({ name: 'פרשת השבוע', year: 2027, season: 'WINTER', weekday: 2, sessionsCount: 4, startDate: addDays(todayDateOnly(), 10), ...body }).expect(201)).body;
  if (open) await api().put(`/api/study/series/${s.id}`).send({ status: 'OPEN', vendorId: 1, startTime: '18:00', endTime: '20:00', description: 'תיאור לאתר', ...body }).expect(200);
  return s.id as number;
}
const detail = async (id: number) => (await api().get(`/api/study/series/${id}`).expect(200)).body;
const register = (id: number, phone: string) => api().post(`${SITE}/series/${id}/register`).send({ phone });

describe('מועדון: מועמדות והחלטה', () => {
  it('מועמדות מהאתר נשמרת וממתינה, ואישור הופך לחבר מועדון עם הודעה', async () => {
    const m = await member();
    await api().post(`${SITE}/club/apply`).send({ phone: m.phone, answers: 'רוצה ללמוד' }).expect(201);
    await api().post(`${SITE}/club/apply`).send({ phone: m.phone }).expect(409); // כבר ממתינה
    const c = (await club()).candidates[0];
    expect(c).toMatchObject({ status: 'PENDING', answers: 'רוצה ללמוד', stale: false });
    await api().post(`/api/study/candidates/${c.id}/decide`).send({ decision: 'APPROVE' }).expect(200);
    await api().post(`/api/study/candidates/${c.id}/decide`).send({ decision: 'APPROVE' }).expect(409);
    const after = await club();
    expect(after.members).toHaveLength(1);
    expect(after.members[0]).toMatchObject({ memberId: m.id, status: 'ACTIVE' });
    expect((await outbox(m.id)).map((x) => x.templateKey)).toEqual(['study.club.received', 'study.club.approved']);
    await api().post(`${SITE}/club/apply`).send({ phone: m.phone }).expect(409); // כבר חבר
  });

  it('דחייה עם סיבה: ברירת המחדל "חוסר התאמה", וסיבה שנבחרה משפיעה על הנוסח', async () => {
    const [a, b] = [await member(), await member()];
    await api().post(`${SITE}/club/apply`).send({ phone: a.phone }).expect(201);
    await api().post(`${SITE}/club/apply`).send({ phone: b.phone }).expect(201);
    const first = await club();
    expect(first.reasons[0]).toMatchObject({ label: 'חוסר התאמה', isDefault: true });
    const mine = await api().post('/api/study/club/reasons').send({ label: 'גיל', messageText: 'המועדון מיועד לטווח גילאים אחר.' }).expect(201);
    const reasonId = mine.body.reasons.find((r: { label: string }) => r.label === 'גיל').id;
    const of = (memberId: number) => first.candidates.find((c: { memberId: number }) => c.memberId === memberId);
    await api().post(`/api/study/candidates/${of(a.id).id}/decide`).send({ decision: 'REJECT' }).expect(200);
    await api().post(`/api/study/candidates/${of(b.id).id}/decide`).send({ decision: 'REJECT', reasonId }).expect(200);
    const rejected = (await club()).candidates;
    expect(rejected.map((c: { rejectionReason: string }) => c.rejectionReason).sort()).toEqual(['גיל', 'חוסר התאמה']);
    expect((await outbox(b.id)).at(-1)!.body).toContain('טווח גילאים אחר');
  });

  it('מועמדות שממתינה יותר משלושה ימים מסומנת, ומופיעה במסך הראשי', async () => {
    const m = await member();
    const c = await prisma.studyClubCandidate.create({ data: { memberId: m.id, submittedAt: new Date(Date.now() - 4 * 86_400_000) } });
    expect((await club()).candidates.find((x: { id: number }) => x.id === c.id).stale).toBe(true);
    const items = (await api().get('/api/home/pending').expect(200)).body.items as { key: string; count: number }[];
    expect(items.find((i) => i.key === 'study-stale')?.count).toBe(1);
    expect(items.find((i) => i.key === 'study-candidates')?.count).toBe(1);
  });

  it('סימון לא פעיל ממלא תאריך עזיבה, ואפשר להחזיר. מי שמתחת למינימום סדרות מסומן', async () => {
    const [, one, two] = [await clubMember(), await clubMember(), await clubMember()];
    const s1 = await series({ year: new Date().getFullYear() });
    const s2 = await series({ year: new Date().getFullYear(), name: 'אחרת', startDate: addDays(todayDateOnly(), 200) });
    for (const [m, sid] of [[one, s1], [two, s1], [two, s2]] as const) await prisma.studySeriesRegistration.create({ data: { seriesId: sid, memberId: m.id, status: 'APPROVED' } });
    const row = (await club()).members.find((x: { memberId: number }) => x.memberId === two.id);
    expect(row.belowMinimum).toBe(false);
    expect((await club()).members.find((x: { memberId: number }) => x.memberId === one.id).belowMinimum).toBe(true);
    const off = (await api().post(`/api/study/club/members/${(await club()).members[0].id}/deactivate`).expect(200)).body;
    expect(off.members[0]).toMatchObject({ status: 'INACTIVE', leftAt: todayDateOnly() });
    expect((await api().post(`/api/study/club/members/${off.members[0].id}/activate`).expect(200)).body.members[0]).toMatchObject({ status: 'ACTIVE', leftAt: null });
  });
});

describe('סדרות והרשמה', () => {
  it('מפגשים שבועיים נוצרים לפי יום, תאריך התחלה ומספר מפגשים', async () => {
    const id = await series();
    const s = await detail(id);
    expect(s.sessions).toHaveLength(4);
    expect(new Set(s.sessions.map((x: { date: string }) => parseDateOnly(x.date).getUTCDay()))).toEqual(new Set([2]));
    expect(s).toMatchObject({ status: 'OPEN', seasonLabel: 'חורף' });
  });

  it('מי שלא חבר מועדון נדחה בהודעה ייעודית. חבר מועדון נרשם וממתין לאישור ידני', async () => {
    const id = await series();
    const out = await member();
    const r = await register(id, out.phone).expect(409);
    expect(r.body.error.code).toBe('NOT_CLUB_MEMBER');
    const inn = await clubMember();
    await register(id, inn.phone).expect(201);
    await register(id, inn.phone).expect(409);
    const s = await detail(id);
    expect(s.registrations).toHaveLength(1);
    expect(s.registrations[0].status).toBe('PENDING');
    await api().post(`/api/study/registrations/${s.registrations[0].id}/decide`).send({ decision: 'APPROVE' }).expect(200);
    expect((await detail(id)).participantsCount).toBe(1);
    expect((await outbox(inn.id)).map((x) => x.templateKey)).toEqual(['study.series.pending', 'study.series.approved']);
  });

  it('לא נרשמים לסדרה שטרם נפתחה, ולא לשתי סדרות באותו זמן', async () => {
    const draft = await series({}, false);
    const m = await clubMember();
    await register(draft, m.phone).expect(409);
    const a = await series();
    const b = await series({ name: 'מקבילה' });
    await register(a, m.phone).expect(201);
    const clash = await register(b, m.phone).expect(409);
    expect(clash.body.error.message).toContain('סדרה אחרת');
    const later = await series({ name: 'אחרי', startDate: addDays(todayDateOnly(), 300) });
    await register(later, m.phone).expect(201);
  });

  it('קריטריון גיל נבחן, ונתון חסר נחשב כלא עומד', async () => {
    const id = await series({ minAge: 20, maxAge: 40 });
    const ok = await clubMember({ birthYear: new Date().getFullYear() - 30 });
    const young = await clubMember({ birthYear: new Date().getFullYear() - 18 });
    const unknown = await clubMember({ birthYear: null });
    await register(id, ok.phone).expect(201);
    await register(id, young.phone).expect(409);
    await register(id, unknown.phone).expect(409);
  });

  it('דחייה ידנית נשמרת עם הסבר, ובדיקה חוזרת מונעת אישור כשהחבר כבר בסדרה אחרת', async () => {
    const a = await series();
    const m = await clubMember();
    await prisma.studySeriesRegistration.create({ data: { seriesId: a, memberId: m.id, status: 'PENDING' } });
    const b = await series({ name: 'מקבילה' });
    await prisma.studySeriesRegistration.create({ data: { seriesId: b, memberId: m.id, status: 'APPROVED' } });
    const [pending] = (await detail(a)).registrations;
    await api().post(`/api/study/registrations/${pending.id}/decide`).send({ decision: 'APPROVE' }).expect(409);
    await api().post(`/api/study/registrations/${pending.id}/decide`).send({ decision: 'REJECT', reason: 'עדיפות למי שלא למד' }).expect(200);
    expect((await detail(a)).registrations[0]).toMatchObject({ status: 'REJECTED', rejectionReason: 'עדיפות למי שלא למד' });
    expect((await outbox(m.id)).at(-1)!.templateKey).toBe('study.series.rejected');
  });

  it('נוכחות: רק למשתתפים מאושרים ורק במפגש שהגיע זמנו', async () => {
    const id = await series({ startDate: addDays(todayDateOnly(), -30) });
    const m = await clubMember();
    const other = await clubMember();
    const reg = await prisma.studySeriesRegistration.create({ data: { seriesId: id, memberId: m.id, status: 'APPROVED' } });
    const pend = await prisma.studySeriesRegistration.create({ data: { seriesId: id, memberId: other.id, status: 'PENDING' } });
    const s = await detail(id);
    const past = s.sessions.find((x: { date: string }) => x.date <= todayDateOnly());
    const future = s.sessions.find((x: { date: string }) => x.date > todayDateOnly());
    await api().put(`/api/study/sessions/${past.id}/attendance`).send({ held: true, presentRegistrationIds: [pend.id] }).expect(400);
    await api().put(`/api/study/sessions/${past.id}/attendance`).send({ held: true, presentRegistrationIds: [reg.id] }).expect(200);
    if (future) await api().put(`/api/study/sessions/${future.id}/attendance`).send({ held: true, presentRegistrationIds: [] }).expect(409);
    const after = await detail(id);
    expect(after.registrations.find((r: { id: number }) => r.id === reg.id).attended).toBe(1);
    expect(after.sessionsHeld).toBe(1);
    const card = (await api().get(`/api/members/${m.id}/study`).expect(200)).body;
    expect(card).toMatchObject({ isMember: true, series: [{ attended: 1, held: 1 }] });
  });

  it('רשימת האתר כוללת פתוחות, מתקיימות כעת ונסגרו, עם סטטוס, ובלי טיוטות', async () => {
    await series({}, false); // טיוטה
    const open = await series({ name: 'פתוחה' });
    const running = await series({ name: 'מתקיימת', startDate: addDays(todayDateOnly(), -7) }); // המפגש הראשון כבר עבר, ויש עוד לפניו
    const done = await series({ name: 'נסגרה' });
    await api().put(`/api/study/series/${done}`).send({ status: 'FINISHED' }).expect(200);
    const items = (await api().get(`${SITE}/series`).expect(200)).body.items as { id: number; status: string; registrationOpen: boolean }[];
    expect(items.map((i) => [i.id, i.status, i.registrationOpen])).toEqual([[open, 'OPEN', true], [running, 'RUNNING', false], [done, 'FINISHED', false]]);
    const member = await clubMember();
    expect((await register(running, member.phone)).status).toBe(409); // רק פתוחה ניתנת להרשמה
  });
});

describe('הצבעות', () => {
  it('חבר מועדון מצביע רק על מה שפתוח, ולא-חבר נדחה', async () => {
    const sid = await series({ name: 'מוסר ואמונה' });
    await api().put(`/api/study/series/${sid}`).send({ status: 'FINISHED' }).expect(200);
    const opt = (await api().get('/api/study/votes').expect(200)).body.options[0];
    const topic = (await api().post('/api/study/votes/items').send({ kind: 'TOPIC', name: 'חסידות' }).expect(201)).body.topics[0];
    const voter = await clubMember();
    const stranger = await member();
    await api().post(`${SITE}/votes`).send({ phone: voter.phone, itemIds: [opt.id] }).expect(400); // עוד לא נפתח
    await api().put(`/api/study/votes/items/${opt.id}`).send({ openNow: true }).expect(200);
    await api().put(`/api/study/votes/items/${topic.id}`).send({ openNow: true }).expect(200);
    expect((await api().get(`${SITE}/votes`).expect(200)).body).toMatchObject({ options: [{ name: 'מוסר ואמונה' }], topics: [{ name: 'חסידות' }] });
    await api().post(`${SITE}/votes`).send({ phone: stranger.phone, itemIds: [opt.id] }).expect(409);
    await api().post(`${SITE}/votes`).send({ phone: voter.phone, itemIds: [opt.id, topic.id], freeTitle: 'הצעה', freeText: 'סדרה על שבת' }).expect(201);
    const v = (await api().get('/api/study/votes').expect(200)).body;
    expect(v.options[0]).toMatchObject({ votes: 1, openNow: true, canDelete: false });
    expect(v.options[0].windows).toEqual([{ openedAt: todayDateOnly(), closedAt: null }]);
    expect(v.units[0]).toMatchObject({ options: ['מוסר ואמונה'], topics: ['חסידות'], freeText: 'סדרה על שבת' });
    expect(v.freeTexts).toHaveLength(1);
  });

  it('רעיון לסדרה חדשה: שם, מעלה הרעיון וטקסט חופשי, נפתח להצבעה ומוצג באתר ובתיעוד', async () => {
    const idea = (await api().post('/api/study/votes/items').send({ kind: 'IDEA', name: 'סדרה על שבת', raisedBy: 'דנה בדויה', description: 'מפגשים על ערב שבת' }).expect(201)).body.ideas[0];
    expect(idea).toMatchObject({ name: 'סדרה על שבת', raisedBy: 'דנה בדויה', description: 'מפגשים על ערב שבת', votes: 0, canDelete: true });
    const voter = await clubMember();
    await api().post(`${SITE}/votes`).send({ phone: voter.phone, itemIds: [idea.id] }).expect(400);
    await api().put(`/api/study/votes/items/${idea.id}`).send({ openNow: true }).expect(200);
    expect((await api().get(`${SITE}/votes`).expect(200)).body.ideas).toMatchObject([{ name: 'סדרה על שבת', description: 'מפגשים על ערב שבת' }]);
    await api().post(`${SITE}/votes`).send({ phone: voter.phone, itemIds: [idea.id] }).expect(201);
    const v = (await api().get('/api/study/votes').expect(200)).body;
    expect(v.ideas[0]).toMatchObject({ votes: 1, canDelete: false });
    expect(v.units[0].ideas).toEqual(['סדרה על שבת']);
    await api().delete(`/api/study/votes/items/${idea.id}`).expect(409);
  });

  it('אפשרות לא נערכת, נושא שצבר 5 הצבעות נעול, ופריט עם הצבעות לא נמחק', async () => {
    const sid = await series({ name: 'א' });
    await api().put(`/api/study/series/${sid}`).send({ status: 'FINISHED' }).expect(200);
    const opt = (await api().get('/api/study/votes').expect(200)).body.options[0];
    const topic = (await api().post('/api/study/votes/items').send({ kind: 'TOPIC', name: 'ב' }).expect(201)).body.topics[0];
    await api().put(`/api/study/votes/items/${opt.id}`).send({ name: 'חדש' }).expect(409);
    await api().put(`/api/study/votes/items/${topic.id}`).send({ name: 'ב2' }).expect(200);
    for (let i = 0; i < 5; i += 1) {
      const m = await clubMember();
      const u = await prisma.studyVoteUnit.create({ data: { memberId: m.id } });
      await prisma.studyVoteChoice.create({ data: { unitId: u.id, itemId: topic.id } });
    }
    await api().put(`/api/study/votes/items/${topic.id}`).send({ name: 'ב3' }).expect(409);
    await api().delete(`/api/study/votes/items/${topic.id}`).expect(409);
    await api().delete(`/api/study/votes/items/${opt.id}`).expect(409);
    await api().post('/api/study/votes/items').send({ kind: 'TOPIC', name: 'ב2' }).expect(409);
  });

  it('כל סדרה שהסתיימה הופכת לאפשרות הצבעה, סגורה עד שהצוות פותח, בלי כפילות', async () => {
    const running = await series({ name: 'סדרה פעילה' });
    const done = await series({ name: 'סדרה שהסתיימה' });
    await api().put(`/api/study/series/${done}`).send({ status: 'FINISHED' }).expect(200);
    const v = (await api().get('/api/study/votes').expect(200)).body;
    expect(v.options.map((o: { name: string }) => o.name)).toEqual(['סדרה שהסתיימה']);
    expect(v.options[0].openNow).toBe(false);
    expect((await api().get(`${SITE}/votes`).expect(200)).body.options).toEqual([]);
    await api().get('/api/study/votes').expect(200); // הרצה חוזרת לא יוצרת כפילות
    expect((await api().get('/api/study/votes').expect(200)).body.options).toHaveLength(1);
    await api().put(`/api/study/votes/items/${v.options[0].id}`).send({ openNow: true }).expect(200);
    expect((await api().get(`${SITE}/votes`).expect(200)).body.options.map((o: { name: string }) => o.name)).toEqual(['סדרה שהסתיימה']);
    await api().post('/api/study/votes/items').send({ kind: 'OPTION', name: 'ידני' }).expect(400);
    expect(running).toBeGreaterThan(0);
  });
});

describe('נתוני הסדרה לכרטיס באתר', () => {
  it('נשמרים, מוחזרים לאתר, ושעות הסדרה עוברות למפגשים שנוצרו', async () => {
    const lecturer = await prisma.vendor.create({ data: { name: 'מרצה בדוי', kind: 'REGULAR' } });
    await prisma.vendor.create({ data: { name: 'מטפל בדוי', kind: 'THERAPIST' } });
    const lecturers = (await api().get('/api/study/lecturers').expect(200)).body;
    expect(lecturers).toEqual([{ id: lecturer.id, name: 'מרצה בדוי' }]);

    const id = await series({
      vendorId: lecturer.id, startTime: '18:00', endTime: '20:00', minAge: 18, maxAge: 30,
      pageUrl: 'https://example.com/series', description: 'פסקה ראשונה\n\nפסקה שנייה',
    });
    const d = await detail(id);
    expect(d.sessions.every((x: { startTime: string; endTime: string }) => x.startTime === '18:00' && x.endTime === '20:00')).toBe(true);

    const item = (await api().get(`${SITE}/series`).expect(200)).body.items.find((x: { id: number }) => x.id === id);
    expect(item).toMatchObject({
      lecturerName: 'מרצה בדוי', startTime: '18:00', endTime: '20:00', participationGrant: 400, minAge: 18, maxAge: 30,
      pageUrl: 'https://example.com/series', description: 'פסקה ראשונה\n\nפסקה שנייה',
    });

    // המלגה המרבית מחושבת לבד לפי מספר המפגשים. אין בטבלה שורה ל-8 מפגשים
    const id8 = await series({ sessionsCount: 8 });
    await api().put(`/api/study/series/${id}`).send({ description: '' }).expect(200);
    expect(((await api().get(`${SITE}/series`).expect(200)).body.items.find((x: { id: number }) => x.id === id)).description).toBeNull();
    const after = (await api().get(`${SITE}/series`).expect(200)).body.items.find((x: { id: number }) => x.id === id8);
    expect(after.participationGrant).toBeNull();
    expect(after.description).toBe('תיאור לאתר');
  });

  it('שעת סיום לפני שעת ההתחלה נדחית', async () => {
    const res = await api().post('/api/study/series').send({ name: 'בדוי', year: 2027, season: 'WINTER', startTime: '20:00', endTime: '18:00' }).expect(400);
    expect(res.body.error.details.fields).toHaveProperty('endTime');
  });
});
