import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { addDays, todayDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** התוכן השיווקי והתמונות של פעילות: מנוהלים ב-CRM ונשלחים לאתר */
const app = createApp();
const api = () => request(app);
const SITE = '/api/site/v1';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
const PDF = Buffer.from('%PDF-1.4 x');

let dir = '';
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-img-')); process.env.UPLOADS_DIR = dir; });
afterAll(() => { delete process.env.UPLOADS_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const savedKey = process.env.SITE_API_KEY;
beforeEach(async () => { delete process.env.SITE_API_KEY; await resetDb(); });
afterEach(() => {
  process.env.AUTH_DISABLED = '1';
  if (savedKey === undefined) delete process.env.SITE_API_KEY; else process.env.SITE_API_KEY = savedKey;
});

async function activity(over: Record<string, unknown> = {}, publish = true) {
  const w = (await api().post('/api/workshops').send({ kind: 'EVENT', name: 'אירוע בדוי', startDate: addDays(todayDateOnly(), 7), ...over }).expect(201)).body;
  if (publish) await api().post(`/api/workshops/${w.id}/publish`).expect(200);
  return w.id as number;
}
const upload = (id: number, kind: string, data: Buffer) =>
  api().post(`/api/workshops/${id}/images/${kind}?name=a.png`).set('Content-Type', 'application/octet-stream').send(data);
const siteItem = async (id: number) => (await api().get(`${SITE}/activities/${id}`).expect(200)).body;
const CONTENT = { facilitatorBio: 'אמנית בדויה', facilitatorLink: 'https://example.com/art', facilitatorIsMember: true, location: 'מקום בדוי', audienceNote: 'לאנשים עם ניסיון בציור', uniqueTrait1: 'כל החומרים כלולים', uniqueTrait2: 'קבוצה קטנה' };

describe('שדות תוכן לאתר', () => {
  it('נשמרים בכרטיס ונשלחים לאתר', async () => {
    const id = await activity();
    expect((await api().put(`/api/workshops/${id}`).send(CONTENT).expect(200)).body).toMatchObject(CONTENT);
    expect(await siteItem(id)).toMatchObject(CONTENT);
  });

  it('סרטון יוטיוב: קישור או קוד הטמעה נשמרים מנורמלים, נשלחים לאתר, וקישור אחר נדחה', async () => {
    const id = await activity();
    await api().put(`/api/workshops/${id}`).send({ videoUrl: '<iframe src="https://www.youtube.com/embed/abcDEF12345" width="1"></iframe>' }).expect(200);
    expect(await siteItem(id)).toMatchObject({ videoUrl: 'https://www.youtube.com/watch?v=abcDEF12345', videoEmbedUrl: 'https://www.youtube.com/embed/abcDEF12345', videoVertical: false });
    await api().put(`/api/workshops/${id}`).send({ videoUrl: 'https://youtube.com/shorts/ZYXwvu98765' }).expect(200);
    expect(await siteItem(id)).toMatchObject({ videoEmbedUrl: 'https://www.youtube.com/embed/ZYXwvu98765', videoVertical: true });
    await api().put(`/api/workshops/${id}`).send({ videoUrl: 'https://example.com/v.mp4' }).expect(400);
    await api().put(`/api/workshops/${id}`).send({ videoUrl: '' }).expect(200);
    expect(await siteItem(id)).toMatchObject({ videoUrl: null, videoEmbedUrl: null });
  });

  it('בפעילות בלי תוכן: ערכים ריקים ובלי תמונות', async () => {
    const id = await activity();
    expect(await siteItem(id)).toMatchObject({ facilitatorBio: null, facilitatorLink: null, facilitatorIsMember: false, location: null, audienceNote: null, uniqueTrait1: null, uniqueTrait2: null, image: null, facilitatorImage: null });
  });

  it('קישור שאינו http או https נדחה', async () => {
    const id = await activity();
    for (const facilitatorLink of ['javascript:alert(1)', 'data:text/html,x', 'example.com'])
      await api().put(`/api/workshops/${id}`).send({ facilitatorLink }).expect(400);
  });
});

describe('תמונות', () => {
  it('תמונה ראשית ותמונת מנחה עולות, והאתר מוריד אותן', async () => {
    const id = await activity();
    await upload(id, 'main', PNG).expect(201);
    await upload(id, 'facilitator', JPG).expect(201);
    const item = await siteItem(id);
    expect(item.image).toMatch(new RegExp(`^/activities/${id}/images/main\\?v=\\d+$`));
    expect(item.facilitatorImage).toMatch(new RegExp(`^/activities/${id}/images/facilitator\\?v=\\d+$`));
    const file = await api().get(`${SITE}${item.image}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(file.body, PNG)).toBe(0);
    expect((await api().get(`/api/workshops/${id}/images/facilitator`).expect(200)).headers['content-type']).toBe('image/jpeg');
    expect((await api().get(`${SITE}/activities`).expect(200)).body.items[0].image).toBe(item.image);
  });

  it('החלפה משנה את הכתובת, והסרה מורידה את התמונה מהאתר', async () => {
    const id = await activity();
    await upload(id, 'main', PNG).expect(201);
    const first = (await siteItem(id)).image;
    await upload(id, 'main', JPG).expect(201);
    expect((await siteItem(id)).image).not.toBe(first);
    await api().delete(`/api/workshops/${id}/images/main`).expect(200);
    expect((await siteItem(id)).image).toBeNull();
    await api().get(`${SITE}/activities/${id}/images/main`).expect(404);
  });

  it('רק JPG או PNG, ורק לסוג תמונה מוכר', async () => {
    const id = await activity();
    await upload(id, 'main', PDF).expect(415);
    await upload(id, 'other', PNG).expect(404);
  });

  it('תמונה של טיוטה או אירוע פנימי לא נחשפת לאתר', async () => {
    const draft = await activity({}, false);
    const internal = await activity({ isInternal: true }, false);
    for (const id of [draft, internal]) {
      await upload(id, 'main', PNG).expect(201);
      await api().get(`${SITE}/activities/${id}/images/main`).expect(404);
    }
  });

  it('עם מפתח אתר: תמונה לא יורדת בלעדיו', async () => {
    const id = await activity();
    await upload(id, 'main', PNG).expect(201);
    process.env.SITE_API_KEY = 'k'.repeat(40);
    await api().get(`${SITE}/activities/${id}/images/main`).expect(401);
    await api().get(`${SITE}/activities/${id}/images/main`).set('x-api-key', 'k'.repeat(40)).expect(200);
  });

  it('תמונה לא יורדת דרך נתיב הקבצים של השפ"ח', async () => {
    const id = await activity();
    await upload(id, 'main', PNG).expect(201);
    const file = await prisma.fileAsset.findFirstOrThrow({ where: { category: 'ACTIVITY_IMAGE' } });
    await api().get(`/api/files/${file.id}/download`).expect(404);
  });

  it('הרשאות: צופה לא מעלה, ורכז פעילות מעלה רק לפעילות שלו', async () => {
    const mine = await activity();
    const other = await activity();
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const by = (role: string) => String(users.find((u) => u.role === role)!.id);
    await prisma.workshop.update({ where: { id: mine }, data: { coordinatorId: Number(by('PROGRAM_COORDINATOR')) } });
    process.env.AUTH_DISABLED = '0';
    await upload(mine, 'main', PNG).set('x-demo-user', by('SOCIAL_WORKER')).expect(403);
    await upload(mine, 'main', PNG).set('x-demo-user', by('PROGRAM_COORDINATOR')).expect(201);
    await upload(other, 'main', PNG).set('x-demo-user', by('PROGRAM_COORDINATOR')).expect(403);
  });
});

/** השדות מגיליון בונת האתר (12.2026) */
describe('שדות נוספים לדף הפעילות', () => {
  const EXTRA = { shortDescription: 'פסקה קצרה', richDescription: '## כותרת\n**מודגש**\n- פריט', priceNote: '450 ש"ח לכל הסדנה', bringNote: 'סינר', facilitatorRole: 'אמנית עץ' };

  it('נשמרים ונשלחים לאתר', async () => {
    const id = await activity();
    expect((await api().put(`/api/workshops/${id}`).send(EXTRA).expect(200)).body).toMatchObject(EXTRA);
    expect(await siteItem(id)).toMatchObject(EXTRA);
  });

  it('תמונת כרטיס נפרדת מהתמונה הראשית', async () => {
    const id = await activity();
    await upload(id, 'card', PNG).expect(201);
    const item = await siteItem(id);
    expect(item.cardImage).toMatch(new RegExp(`^/activities/${id}/images/card\\?v=\\d+$`));
    expect(item.image).toBeNull();
    await api().get(`${SITE}${item.cardImage}`).expect(200);
    await api().delete(`/api/workshops/${id}/images/card`).expect(200);
    expect((await siteItem(id)).cardImage).toBeNull();
  });

  it('שם והסבר לכל מפגש', async () => {
    const id = await activity();
    const [s] = (await api().get(`/api/workshops/${id}/sessions`).expect(200)).body;
    const items = [{ id: s.id, title: 'מפגש ראשון', summary: 'מכירים את החומר' }];
    await api().put(`/api/workshops/${id}/session-texts`).send({ items }).expect(200);
    expect((await siteItem(id)).sessions[0]).toMatchObject({ title: 'מפגש ראשון', summary: 'מכירים את החומר' });
    expect((await api().get(`/api/workshops/${id}/sessions`).expect(200)).body[0]).toMatchObject({ title: 'מפגש ראשון' });
  });

  it('אי אפשר לשנות מפגש של פעילות אחרת', async () => {
    const a = await activity();
    const b = await activity();
    const [s] = (await api().get(`/api/workshops/${b}/sessions`).expect(200)).body;
    await api().put(`/api/workshops/${a}/session-texts`).send({ items: [{ id: s.id, title: 'x' }] }).expect(404);
    expect((await siteItem(b)).sessions[0].title).toBeNull();
  });

  it('מצב ההרשמה לאתר', async () => {
    const id = await activity();
    const state = async () => (await siteItem(id)).registrationState;
    const set = (data: object) => prisma.workshop.update({ where: { id }, data });
    expect(await state()).toBe('OPEN');
    await set({ registrationOpen: false, waitlistEnabled: true });
    expect(await state()).toBe('CLOSED_WAITLIST');
    await set({ waitlistEnabled: false });
    expect(await state()).toBe('CLOSED');
    await set({ registrationMode: 'NOT_NEEDED' });
    expect(await state()).toBe('NOT_REQUIRED');
    await set({ status: 'FINISHED' });
    expect(await state()).toBe('FINISHED');
    await set({ status: 'CANCELLED' });
    expect(await state()).toBe('CANCELLED');
    expect((await api().get(`${SITE}/activities`).expect(200)).body.items).toEqual([]);
  });
});

describe('תמונה בכרטיס "בקרוב"', () => {
  const PNG2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  it('עולה, האתר מקבל נתיב ומוריד אותה, והחלפה והסרה מתעדכנות', async () => {
    const card = (await api().post('/api/soon').send({ name: 'סדנה בדויה' }).expect(201)).body;
    await api().post(`/api/soon/${card.id}/publish`).send({ published: true }).expect(200);
    expect((await api().get(`${SITE}/soon`).expect(200)).body[0].image).toBeNull();
    await api().post(`/api/soon/${card.id}/image`).set('Content-Type', 'application/octet-stream').send(Buffer.from('%PDF-1.4 x')).expect(415);
    await api().post(`/api/soon/${card.id}/image`).set('Content-Type', 'application/octet-stream').send(PNG2).expect(201);
    const item = (await api().get(`${SITE}/soon`).expect(200)).body[0];
    expect(item.image).toMatch(new RegExp(`^/soon/${card.id}/image\\?v=\\d+$`));
    expect(item.cardImage).toMatch(new RegExp(`^/soon/${card.id}/images/card\\?v=\\d+$`));
    expect(Buffer.compare((await api().get(`${SITE}${item.cardImage}`).expect(200)).body, PNG2)).toBe(0);
    const file = await api().get(`${SITE}${item.image}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(file.body, PNG2)).toBe(0);
    await api().get(`/api/soon/${card.id}/image`).expect(200);
    await api().delete(`/api/soon/${card.id}/image`).expect(200);
    expect((await api().get(`${SITE}/soon`).expect(200)).body[0].image).toBeNull();
    await api().get(`${SITE}/soon/${card.id}/image`).expect(404);
  });
});

describe('שמירת המקור לחיתוך מחדש', () => {
  const ORIG = Buffer.from([0xff, 0xd8, 0xff, 9, 9, 9]);
  const CUT = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const bin = (r: request.Test) => r.set('Content-Type', 'application/octet-stream');
  it('סדנה: המקור נשמר אחרי החתוך, מוחזר, ונמחק עם החלפה והסרה', async () => {
    const id = (await api().post('/api/workshops').send({ name: 'סדנת חיתוך', kind: 'WORKSHOP' }).expect(201)).body.id as number;
    await bin(api().post(`/api/workshops/${id}/images/card/original`)).send(ORIG).expect(409);
    await bin(api().post(`/api/workshops/${id}/images/card`)).send(CUT).expect(201);
    await bin(api().post(`/api/workshops/${id}/images/card/original`)).send(Buffer.from('text')).expect(415);
    const w = (await bin(api().post(`/api/workshops/${id}/images/card/original`)).send(ORIG).expect(201)).body;
    expect(w.originalImages).toEqual({ card: true, main: false, facilitator: false });
    expect(Buffer.compare((await api().get(`/api/workshops/${id}/images/card/original`).expect(200)).body, ORIG)).toBe(0);
    await bin(api().post(`/api/workshops/${id}/images/card`)).send(CUT).expect(201);
    await api().get(`/api/workshops/${id}/images/card/original`).expect(404);
    await bin(api().post(`/api/workshops/${id}/images/card/original`)).send(ORIG).expect(201);
    await api().delete(`/api/workshops/${id}/images/card`).expect(200);
    await api().get(`/api/workshops/${id}/images/card/original`).expect(404);
  });
  it('כרטיס "בקרוב": אותו כלל', async () => {
    const card = (await api().post('/api/soon').send({ name: 'סדנה בדויה' }).expect(201)).body;
    await bin(api().post(`/api/soon/${card.id}/image/original`)).send(ORIG).expect(409);
    await bin(api().post(`/api/soon/${card.id}/image`)).send(CUT).expect(201);
    expect((await bin(api().post(`/api/soon/${card.id}/image/original`)).send(ORIG).expect(201)).body.hasOriginal).toBe(true);
    expect(Buffer.compare((await api().get(`/api/soon/${card.id}/image/original`).expect(200)).body, ORIG)).toBe(0);
    await api().delete(`/api/soon/${card.id}/image`).expect(200);
    await api().get(`/api/soon/${card.id}/image/original`).expect(404);
  });
});
