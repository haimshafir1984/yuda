import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

/** תמונות לסדרת צא ולמד, כמו בסדנה: כרטיס ותמונה ראשית */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
const PDF = Buffer.from('%PDF-1.4 x');

let dir = '';
const savedKey = process.env.SITE_API_KEY;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-series-img-')); process.env.UPLOADS_DIR = dir; delete process.env.SITE_API_KEY; });
afterAll(() => {
  delete process.env.UPLOADS_DIR;
  if (savedKey !== undefined) process.env.SITE_API_KEY = savedKey;
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => resetDb());

const series = async (status = 'OPEN') => (await prisma.studySeries.create({ data: { name: 'סדרת טסט', year: 2027, season: 'WINTER', status } })).id;
const upload = (url: string, data: Buffer) => api().post(`${url}?name=a.png`).set('Content-Type', 'application/octet-stream').send(data);
const siteItem = async (id: number) => (await api().get(`${SITE}/study/series`).expect(200)).body.items.find((x: { id: number }) => x.id === id);

describe('תמונות סדרה', () => {
  it('מועלות בכרטיס ונשלחות לאתר, עם מקור לחיתוך מחדש', async () => {
    const id = await series();
    expect(await siteItem(id)).toMatchObject({ cardImage: null, image: null });
    const url = `/api/study/series/${id}/images`;
    await upload(`${url}/card`, JPG).expect(201);
    await upload(`${url}/main`, PNG).expect(201);
    await upload(`${url}/main/original`, JPG).expect(201);
    const card = (await api().get(`/api/study/series/${id}`).expect(200)).body;
    expect(card.imageFileId).toEqual(expect.any(Number));
    expect(card.originalImages).toEqual({ card: false, main: true });
    await api().get(`${url}/main/original`).expect(200);

    const item = await siteItem(id);
    expect(item.cardImage).toMatch(new RegExp(`^/study/series/${id}/images/card\\?v=\\d+$`));
    expect(item.image).toMatch(new RegExp(`^/study/series/${id}/images/main\\?v=\\d+$`));
    const file = await api().get(`${SITE}${item.image}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(file.body, PNG)).toBe(0);

    await api().delete(`${url}/main`).expect(200);
    expect((await siteItem(id)).image).toBeNull();
    await api().get(`${SITE}/study/series/${id}/images/main`).expect(404);
  });

  it('רק JPG או PNG, ורק לסוג תמונה מוכר', async () => {
    const id = await series();
    await upload(`/api/study/series/${id}/images/main`, PDF).expect(415);
    await upload(`/api/study/series/${id}/images/facilitator`, PNG).expect(404);
    await upload('/api/study/series/999/images/main', PNG).expect(404);
  });

  it('טיוטה או סדרה שהוסרה: התמונה לא יוצאת לאתר', async () => {
    const draft = await series('DRAFT');
    const removed = await series();
    for (const id of [draft, removed]) await upload(`/api/study/series/${id}/images/card`, PNG).expect(201);
    await api().post(`/api/removed/series/${removed}/hide`).expect(200);
    for (const id of [draft, removed]) await api().get(`${SITE}/study/series/${id}/images/card`).expect(404);
  });
});
