import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetDb } from './helpers';

/** סוגי סדנה ואירוע: סוציאלי ותכנית סדרה יחד, ובאירוע סוג אחד בלבד */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { await resetDb(); });

const create = (body: object) => api().post('/api/workshops').send({ name: 'פעילות בדויה', ...body });

describe('סוגי פעילות', () => {
  it('סדנה יכולה להיות גם של תכנית סדרה וגם סוציאלית', async () => {
    const w = (await create({ kind: 'WORKSHOP', activityType: 'SERIES', seriesName: 'סדרה בדויה', isSocial: true }).expect(201)).body;
    expect(w).toMatchObject({ activityType: 'SERIES', seriesName: 'סדרה בדויה', isSocial: true, socialType: 'GENERAL' });
  });

  it('אירוע קבוע וסוציאלי שומר את שניהם, וביטול הסימון לא משנה את הסוג', async () => {
    const w = (await create({ kind: 'EVENT', activityType: 'FIXED', fixedType: 'חמישי בחצר', isSocial: true }).expect(201)).body;
    expect(w).toMatchObject({ activityType: 'FIXED', fixedType: 'חמישי בחצר', isSocial: true });
    const off = (await api().put(`/api/workshops/${w.id}`).send({ isSocial: false }).expect(200)).body;
    expect(off).toMatchObject({ activityType: 'FIXED', isSocial: false, socialType: null });
  });

  it('אירוע יכול להיות רק דבר אחד', async () => {
    const res = await create({ kind: 'EVENT', activityType: 'FIXED', fixedType: 'חמישי בחצר', isHoliday: true }).expect(400);
    expect(res.body.error.details.fields).toHaveProperty('activityType');
    const w = (await create({ kind: 'EVENT', isHoliday: true }).expect(201)).body;
    await api().put(`/api/workshops/${w.id}`).send({ isAnniversary: true }).expect(400);
  });
});
