import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** מסך ראשי: פניות פתוחות לפי סוג, והפנינג בירוקרטיה באדום מעל מספר שנקבע */
const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const as = (role: string) => ({ 'x-demo-user': ids[role] });

beforeEach(async () => {
  process.env.AUTH_DISABLED = '0';
  await resetDb();
  await ensureDefaultUsers();
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

const open = async (type: string, count: number, status = 'NEW') => {
  const m = await prisma.member.create({ data: { firstName: 'חבר', lastName: 'בדוי', phone: '0510000001', phoneNormalized: '0510000001', joinDate: parseDateOnly('2024-01-01') } });
  for (let i = 0; i < count; i++) await prisma.serviceRequest.create({ data: { memberId: m.id, type, subject: 'בדיקה', openedAt: new Date(), source: 'MANUAL', status } });
};

describe('פניות פתוחות לפי סוג', () => {
  it('סופר רק פניות פתוחות, לפי סוג', async () => {
    await open('SUPPORT', 2); await open('SUPPORT', 1, 'HANDLED'); await open('BUREAUCRATIC', 3, 'IN_PROGRESS');
    const r = await api().get('/api/home/requests-overview').set(as('LEAD_SOCIAL_WORKER'));
    expect(r.status).toBe(200);
    const by = Object.fromEntries(r.body.items.map((i: { type: string; count: number }) => [i.type, i.count]));
    expect(by).toMatchObject({ SUPPORT: 2, BUREAUCRATIC: 3, HEALTH: 0 });
    expect(r.body.total).toBe(5);
  });

  it('בירוקרטיה מסומנת באדום מהמספר שנקבע, וברירת המחדל 10', async () => {
    await open('BUREAUCRATIC', 4);
    let r = await api().get('/api/home/requests-overview').set(as('LEAD_SOCIAL_WORKER'));
    expect(r.body.threshold).toBe(10);
    expect(r.body.items.find((i: { type: string }) => i.type === 'BUREAUCRATIC').alert).toBe(false);
    expect((await api().put('/api/home/bureaucracy-threshold').set(as('GENERAL_MANAGER')).send({ threshold: 4 })).status).toBe(200);
    r = await api().get('/api/home/requests-overview').set(as('LEAD_SOCIAL_WORKER'));
    expect(r.body.items.find((i: { type: string }) => i.type === 'BUREAUCRATIC').alert).toBe(true);
    expect(r.body.items.find((i: { type: string }) => i.type === 'SUPPORT').alert).toBe(false);
  });

  it('שינוי המספר: רק מי שמנהל הגדרות, ורק מספר תקין', async () => {
    expect((await api().put('/api/home/bureaucracy-threshold').set(as('LEAD_SOCIAL_WORKER')).send({ threshold: 5 })).status).toBe(403);
    expect((await api().put('/api/home/bureaucracy-threshold').set(as('GENERAL_MANAGER')).send({ threshold: 0 })).status).toBe(400);
  });

  it('אחות רואה רק את הקטגוריה שלה; מי בלי גישה לפניות לא רואה את הכרטיס', async () => {
    await open('HEALTH', 2); await open('SUPPORT', 5);
    const nurse = await api().get('/api/home/requests-overview').set(as('NURSE'));
    expect(nurse.body.items.map((i: { type: string }) => i.type)).toEqual(['HEALTH']);
    expect(nurse.body.total).toBe(2);
    const fin = await api().get('/api/home/requests-overview').set(as('FINANCE_MANAGER'));
    expect(fin.body).toMatchObject({ visible: false, items: [] });
  });
});
