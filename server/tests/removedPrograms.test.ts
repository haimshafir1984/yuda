import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { LEVEL, areaOfPath, requiredLevel } from '../src/auth/permissions';
import { prisma } from '../src/db';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** "הסרה" של תכניות: לא נמחקות, רק לא מופיעות ברשימות, ואפשר להחזיר */
const app = createApp();
const api = () => request(app);

const KINDS = {
  series: { make: () => prisma.studySeries.create({ data: { name: 'סדרת טסט', year: 2027, season: 'WINTER', status: 'OPEN' } }), list: async () => (await api().get('/api/study/series').expect(200)).body },
  programs: { make: () => prisma.seriesProgram.create({ data: { name: 'תכנית טסט' } }), list: async () => (await api().get('/api/series-programs').expect(200)).body },
  soon: { make: () => prisma.soonCard.create({ data: { name: 'בקרוב טסט', published: true } }), list: async () => (await api().get('/api/soon').expect(200)).body },
  scholarships: { make: () => prisma.scholarshipCycle.create({ data: { name: 'מחזור טסט', year: 2027, registrationOpen: true, sitePublished: true } }), list: async () => (await api().get('/api/scholarships').expect(200)).body.cycles },
  mutual: { make: () => prisma.mutualCycle.create({ data: { name: 'אלו לאלו טסט', year: 2027 } }), list: async () => (await api().get('/api/mutual').expect(200)).body.cycles },
  shabbat: { make: () => prisma.shabbatMeal.create({ data: { date: new Date('2027-01-02') } }), list: async () => (await api().get('/api/shabbat-meals').expect(200)).body },
};
const ids = (body: unknown) => ((body as { items?: unknown[] }).items ?? (body as unknown[])).map((x) => (x as { id: number }).id);

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
});

describe('הסרה של תכניות', () => {
  for (const [kind, k] of Object.entries(KINDS)) {
    it(`${kind}: יוצאת מהרשימה, מופיעה ב"מוסרים", וחוזרת`, async () => {
      const { id } = await k.make();
      expect(ids(await k.list())).toContain(id);
      await api().post(`/api/removed/${kind}/${id}/hide`).expect(200);
      expect(ids(await k.list())).not.toContain(id);
      const removed = (await api().get(`/api/removed/${kind}`).expect(200)).body;
      expect(removed).toEqual([{ id, name: expect.any(String) }]);
      await api().post(`/api/removed/${kind}/${id}/unhide`).expect(200);
      expect(ids(await k.list())).toContain(id);
      expect((await api().get(`/api/removed/${kind}`)).body).toEqual([]);
    });
  }

  it('מזהה שלא קיים מחזיר 404', async () => {
    await api().post('/api/removed/series/999/hide').expect(404);
  });

  it('דורשת הרשאת ניהול באזור הפעילויות, גם לצפייה ברשימת המוסרים', () => {
    for (const [method, path] of [['GET', '/removed/series'], ['POST', '/removed/soon/3/hide'], ['POST', '/removed/shabbat/3/unhide']]) {
      expect(areaOfPath(path)).toBe('workshops');
      expect(requiredLevel(method, path)).toBe(LEVEL.MANAGE);
    }
  });

  it('תכנית שהוסרה לא נשלחת לאתר ולא מקבלת הרשמות', async () => {
    const series = await KINDS.series.make();
    const cycle = await KINDS.scholarships.make();
    const card = await KINDS.soon.make();
    const m = await prisma.member.create({ data: { firstName: 'טסט', lastName: 'אתר', phone: '054-7400001', phoneNormalized: '0547400001', gender: 'FEMALE', birthYear: 1990, status: 'ACTIVE', joinDate: new Date() } });
    await api().post(`/api/removed/series/${series.id}/hide`).expect(200);
    await api().post(`/api/removed/scholarships/${cycle.id}/hide`).expect(200);
    await api().post(`/api/removed/soon/${card.id}/hide`).expect(200);

    const { openSeries, register } = await import('../src/services/studyService');
    const { publicCycles, assertTakesApplications } = await import('../src/services/scholarshipService');
    const { publicSoon, addInterest } = await import('../src/services/soonService');
    expect(await openSeries()).toEqual([]);
    expect(await publicCycles()).toEqual([]);
    expect(await publicSoon()).toEqual([]);
    await expect(register(series.id, m.id, {})).rejects.toMatchObject({ status: 404 });
    await expect(assertTakesApplications(cycle.id)).rejects.toMatchObject({ status: 404 });
    await expect(addInterest(card.id, m.id)).rejects.toMatchObject({ status: 404 });
  });

  it('פעילות שהוסרה לא מוצגת בדף הציבורי', async () => {
    const w = await prisma.workshop.create({ data: { kind: 'WORKSHOP', name: 'סדנת טסט', format: 'SINGLE', status: 'PUBLISHED' } });
    await api().get(`/api/public/workshops/${w.id}`).expect(200);
    await api().post(`/api/workshops/${w.id}/hide`).expect(200);
    await api().get(`/api/public/workshops/${w.id}`).expect(404);
  });
});
