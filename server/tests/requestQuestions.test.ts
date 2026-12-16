import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetDb } from './helpers';

/** "הגדרת שאלות" לכל סוג פנייה, והגשת התשובות מהאתר */
const app = createApp();
const api = () => request(app);
const KEY = 'k'.repeat(40);
const saved = process.env.SITE_API_KEY;
beforeAll(() => { process.env.SITE_API_KEY = KEY; });
afterAll(() => { process.env.SITE_API_KEY = saved; });
beforeEach(async () => { await resetDb(); });

const site = (method: 'get' | 'post', url: string) => api()[method](`/api/site/v1${url}`).set('x-api-key', KEY);
const add = async (body: object) => (await api().post('/api/request-questions').send({ requestType: 'RIGHTS', ...body }).expect(201)).body;

describe('שאלות לפי סוג פנייה', () => {
  it('שאלת בחירה דורשת שתי אפשרויות, והסרה מורידה מהטופס', async () => {
    await api().post('/api/request-questions').send({ requestType: 'RIGHTS', text: 'איזו זכות?', type: 'SINGLE_CHOICE', options: ['א'] }).expect(400);
    const q = await add({ text: 'ספרו עוד', type: 'TEXT' });
    await api().delete(`/api/request-questions/${q.id}`).expect(204);
    expect((await api().get('/api/request-questions').expect(200)).body).toEqual([]);
  });

  it('האתר מקבל את השאלות, והתשובות נשמרות בתיאור הפנייה', async () => {
    const q = await add({ text: 'איזו זכות?', type: 'SINGLE_CHOICE', required: true, options: ['דיור', 'קצבה'] });
    const cats = (await site('get', '/aid-requests/categories').expect(200)).body;
    expect(cats.find((c: { value: string }) => c.value === 'RIGHTS').questions).toEqual([{ id: q.id, text: 'איזו זכות?', type: 'SINGLE_CHOICE', required: true, options: ['דיור', 'קצבה'] }]);

    await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'פונה', phone: '050-1112223' }).expect(201);
    const body = { phone: '050-1112223', category: 'RIGHTS', description: 'צריך עזרה' };
    await site('post', '/aid-requests').send({ ...body, answers: [] }).expect(400);
    await site('post', '/aid-requests').send({ ...body, answers: [{ questionId: q.id, value: 'אחר' }] }).expect(400);
    await site('post', '/aid-requests').send({ ...body, answers: [{ questionId: q.id, value: 'דיור' }] }).expect(201);
    // אתר שעוד לא שולח answers ממשיך לעבוד
    await site('post', '/aid-requests').send({ ...body, category: 'HEALTH' }).expect(201);
    const list = (await api().get('/api/service-requests').expect(200)).body;
    const rows = Array.isArray(list) ? list : list.items;
    expect(rows.map((r: { description: string }) => r.description).sort()).toEqual(['צריך עזרה', 'צריך עזרה\n\nאיזו זכות?: דיור']);
  });
});
