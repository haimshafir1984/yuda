import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);

beforeEach(async () => { await resetDb(); });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const message = (name: string, status = 'NEW') => prisma.contactMessage.create({ data: { name, phone: '050-0000000', message: 'הודעה בדויה', status } });
const userId = async (role: string) => String((await prisma.appUser.findFirstOrThrow({ where: { role } })).id);

describe('התראה על פנייה חדשה מ"יצירת קשר"', () => {
  it('סופרת רק פניות בסטטוס חדש', async () => {
    await message('א');
    await message('ב');
    await message('ג', 'HANDLED');
    expect((await api().get('/api/contact-messages/new-count').expect(200)).body).toEqual({ count: 2 });
  });

  it('חסומה למי שאין לו גישה לפניות', async () => {
    await ensureDefaultUsers();
    process.env.AUTH_DISABLED = '0';
    await api().get('/api/contact-messages/new-count').set('x-demo-user', await userId('NURSE')).expect(403);
  });
});

describe('רשימת המגשרים', () => {
  it('כוללת רק משתמשים עם תפקיד מגשר, גם כתפקיד נוסף', async () => {
    await ensureDefaultUsers();
    const { staff, mediators } = (await api().get('/api/service-meta').expect(200)).body;
    const expected = await prisma.appUser.findMany({ where: { OR: [{ role: 'MEDIATOR' }, { extraRoles: { some: { role: 'MEDIATOR' } } }] }, orderBy: { id: 'asc' } });
    expect(mediators).toEqual(expected.map((u) => u.name));
    expect(staff.length).toBeGreaterThan(mediators.length);
  });
});
