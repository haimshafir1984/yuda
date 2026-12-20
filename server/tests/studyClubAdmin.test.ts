import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { runClubYearEnd } from '../src/services/studyClubAdmin';
import { resetDb } from './helpers';

/** צא ולמד: בדיקת סוף שנה במועדון ושליחת מייל לחברים */
const app = createApp();
const api = () => request(app);
const YEAR = new Date().getFullYear();
let n = 0;
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); await ensureDefaultTemplates(); n = 0; });

const clubMember = async (joinedAt = `${YEAR - 1}-01-01`, seriesCount = 0) => {
  n += 1;
  const digits = `053000${String(n).padStart(4, '0')}`;
  const m = await prisma.member.create({ data: { firstName: `חבר${n}`, lastName: 'בדוי', phone: digits, phoneNormalized: digits, joinDate: parseDateOnly('2024-01-01'), birthYear: 1998 } });
  const cm = await prisma.studyClubMember.create({ data: { memberId: m.id, joinedAt } });
  for (let i = 0; i < seriesCount; i += 1) {
    const s = await prisma.studySeries.create({ data: { name: `סדרה ${n}-${i}`, year: YEAR, season: 'WINTER' } });
    await prisma.studySeriesRegistration.create({ data: { seriesId: s.id, memberId: m.id, status: 'APPROVED' } });
  }
  return { m, cm };
};
const outbox = async (memberId: number) => (await prisma.outboxMessage.findMany({ where: { memberId }, orderBy: { id: 'asc' } }));
const setDay = (yearEndDay: string | null) => api().put('/api/study/points/settings').send({ launchStart: null, launchEnd: null, resetDay: null, yearEndDay }).expect(200);
const at = (md: string, hour = 9) => { const [mo, d] = md.split('-').map(Number); return new Date(YEAR, mo - 1, d, hour); };

describe('בדיקת סוף שנה במועדון', () => {
  it('כבויה עד שמגדירים תאריך, ולפני התאריך לא עושה כלום', async () => {
    await clubMember();
    expect(await runClubYearEnd(at('09-20'))).toEqual({ notified: 0, removed: 0 });
    await setDay('09-10');
    expect(await runClubYearEnd(at('09-09'))).toEqual({ notified: 0, removed: 0 });
  });

  it('הודעה למי שלא עמד בתנאי, שבוע לדבר עם מנהל, והסרה אוטומטית אלא אם סומן "ממשיך"', async () => {
    await setDay('09-10');
    const none = await clubMember();
    const kept = await clubMember();
    const ok = await clubMember(undefined, 2);
    const late = await clubMember(`${YEAR}-09-20`);

    expect(await runClubYearEnd(at('09-10'))).toEqual({ notified: 2, removed: 0 }); // none ו-kept; ok עמד בתנאי; late הצטרף אחרי התאריך
    expect((await outbox(none.m.id)).map((x) => x.templateKey)).toEqual(['study.club.removalNotice']);
    expect((await outbox(none.m.id))[0].body).toContain('17/09');
    expect(await outbox(ok.m.id)).toHaveLength(0);
    expect(await outbox(late.m.id)).toHaveLength(0);
    expect(await runClubYearEnd(at('09-11'))).toEqual({ notified: 0, removed: 0 }); // הרצה חוזרת לא שולחת שוב

    const club = (await api().get('/api/study/club').expect(200)).body;
    expect(club.members.find((m: { id: number }) => m.id === none.cm.id).removal).toMatchObject({ removalDate: `${YEAR}-09-17` });

    await api().post(`/api/study/club/members/${kept.cm.id}/keep`).expect(200);
    expect(await runClubYearEnd(at('09-16'))).toEqual({ notified: 0, removed: 0 }); // עוד לא עבר שבוע
    expect(await runClubYearEnd(at('09-17'))).toEqual({ notified: 0, removed: 1 });

    expect((await outbox(none.m.id)).map((x) => x.templateKey)).toEqual(['study.club.removalNotice', 'study.club.removed']);
    expect((await prisma.studyClubMember.findUnique({ where: { id: none.cm.id } }))).toMatchObject({ status: 'INACTIVE', leftAt: `${YEAR}-09-17` });
    expect((await prisma.studyClubMember.findUnique({ where: { id: kept.cm.id } }))!.status).toBe('ACTIVE');
    expect((await outbox(kept.m.id)).map((x) => x.templateKey)).toEqual(['study.club.removalNotice']);
    expect(await runClubYearEnd(at('09-18'))).toEqual({ notified: 0, removed: 0 });
  });

  it('חבר שהשלים את התנאי בשבוע ההמתנה לא מוסר, והחזרה ידנית מונעת הסרה חוזרת', async () => {
    await setDay('09-10');
    const a = await clubMember();
    const b = await clubMember();
    await runClubYearEnd(at('09-10'));
    for (let i = 0; i < 2; i += 1) {
      const s = await prisma.studySeries.create({ data: { name: `השלמה ${i}`, year: YEAR, season: 'SUMMER' } });
      await prisma.studySeriesRegistration.create({ data: { seriesId: s.id, memberId: a.m.id, status: 'APPROVED' } });
    }
    await api().post(`/api/study/club/members/${b.cm.id}/deactivate`).expect(200);
    await api().post(`/api/study/club/members/${b.cm.id}/activate`).expect(200);
    expect(await runClubYearEnd(at('09-20'))).toEqual({ notified: 0, removed: 0 });
    expect((await prisma.studyClubMember.findUnique({ where: { id: a.cm.id } }))!.status).toBe('ACTIVE');
    expect((await prisma.studyClubMember.findUnique({ where: { id: b.cm.id } }))!.status).toBe('ACTIVE');
  });
});

describe('שלח מייל לחברים', () => {
  it('נוסח חופשי, מספר הסדרות השנה, תזכורת למי שמתחת לשתיים וקישור לדף האישי', async () => {
    const few = await clubMember(undefined, 1);
    const enough = await clubMember(undefined, 2);
    const inactive = await clubMember();
    await prisma.studyClubMember.update({ where: { id: inactive.cm.id }, data: { status: 'INACTIVE' } });

    await api().post('/api/study/club/broadcast').send({ subject: '', text: 'x' }).expect(400);
    await api().post('/api/study/club/broadcast').send({ subject: 'כותרת', text: 'x', url: 'לא קישור' }).expect(400);
    const r = (await api().post('/api/study/club/broadcast').send({ subject: 'סדרות חדשות', text: 'נפתחו סדרות חדשות', url: 'https://example.com/series' }).expect(200)).body;
    expect(r.total).toBe(2);

    const [a] = await outbox(few.m.id);
    expect(a.subject).toBe('סדרות חדשות');
    expect(a.body).toContain('שלום חבר1');
    expect(a.body).toContain('נפתחו סדרות חדשות');
    expect(a.body).toContain('https://example.com/series');
    expect(a.body).toContain(`ב-${YEAR} השתתפת ב-1 סדרות`);
    expect(a.body).toContain('צריך להשתתף בשתי סדרות בשנה');
    expect(a.body).toContain('/my-events');
    const [b] = await outbox(enough.m.id);
    expect(b.body).toContain(`ב-${YEAR} השתתפת ב-2 סדרות`);
    expect(b.body).not.toContain('צריך להשתתף בשתי סדרות');
    expect(await outbox(inactive.m.id)).toHaveLength(0);
  });
});
