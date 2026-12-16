import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetDb } from './helpers';

/** תקופת ניסיון: רק הפעילות שהוגדרה, עד הוצאה ידנית */
const app = createApp();
const api = () => request(app);
const KEY = 'k'.repeat(40);
const saved = process.env.SITE_API_KEY;
beforeAll(() => { process.env.SITE_API_KEY = KEY; });
afterAll(() => { process.env.SITE_API_KEY = saved; });
beforeEach(async () => { await resetDb(); });

const activity = async (name: string) => {
  const w = (await api().post('/api/workshops').send({ kind: 'EVENT', name, startDate: '2030-01-05' }).expect(201)).body;
  await api().put(`/api/workshops/${w.id}`).send({ status: 'PUBLISHED' }).expect(200);
  return w.id as number;
};
const member = async () => (await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'ניסיון', phone: '050-1112224' }).expect(201)).body.id as number;

describe('תקופת ניסיון', () => {
  it('חוסמת הרשמה לכל פעילות חוץ מזו שהוגדרה, עד שמוציאים', async () => {
    const [allowed, other, memberId] = [await activity('גינה'), await activity('קדרות'), await member()];
    await api().post(`/api/members/${memberId}/probations`).send({}).expect(400);
    const p = (await api().post(`/api/members/${memberId}/probations`).send({ workshopId: allowed }).expect(201)).body.items[0];
    expect(p).toMatchObject({ activity: 'גינה', active: true });
    await api().post(`/api/members/${memberId}/probations`).send({ activityText: 'עוד' }).expect(409);

    const blocked = await api().post(`/api/workshops/${other}/registrations`).send({ memberId }).expect(403);
    expect(blocked.body.error.code).toBe('PROBATION');
    const site = await api().post(`/api/site/v1/activities/${other}/check`).set('x-api-key', KEY).send({ phone: '050-1112224' }).expect(409);
    expect(site.body.error).toMatchObject({ code: 'BLOCKED', message: 'מצטערים, אתה לא יכול להירשם. אנא פנה לצוות החצר.' });
    await api().post(`/api/workshops/${allowed}/registrations`).send({ memberId }).expect(201);

    await api().post(`/api/members/${memberId}/probations/${p.id}/notes`).send({ text: 'הגיע בזמן' }).expect(201);
    const done = (await api().post(`/api/members/${memberId}/probations/${p.id}/end`).send({ note: 'הסתיים יפה' }).expect(200)).body.items[0];
    expect(done).toMatchObject({ active: false, endNote: 'הסתיים יפה', notes: [{ text: 'הגיע בזמן' }] });
    await api().post(`/api/workshops/${other}/registrations`).send({ memberId }).expect(201);
  });

  it('פעילות ידנית חוסמת הכל, וההרשמות הקיימות מוצגות ולא מבוטלות', async () => {
    const [w, memberId] = [await activity('קדרות'), await member()];
    await api().post(`/api/workshops/${w}/registrations`).send({ memberId }).expect(201);
    const res = (await api().post(`/api/members/${memberId}/probations`).send({ activityText: 'עזרה בגינה' }).expect(201)).body;
    expect(res.otherRegistrations).toEqual([{ id: w, name: 'קדרות' }]);
  });
});
