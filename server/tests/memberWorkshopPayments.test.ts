import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** כרטסת חבר: כספים ששילם על סדנאות ואירועים (מדווח מהרשמה באתר) */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const member = () => prisma.member.create({ data: { firstName: 'דנה', lastName: 'בדויה', phone: '050-0000001', phoneNormalized: '0500000001', joinDate: parseDateOnly('2026-01-01') } });
const workshop = (name: string) => prisma.workshop.create({ data: { kind: 'WORKSHOP', name, format: 'SINGLE', status: 'PUBLISHED', isPaid: true, price: 100 } });

describe('כספים ששילם על סדנאות ואירועים', () => {
  it('מציג רק הרשמות שדווח עליהן תשלום, מהחדש לישן', async () => {
    const m = await member();
    const a = await workshop('סדנת בישול'); const b = await workshop('ערב שירה'); const c = await workshop('סדנה בלי תשלום');
    await prisma.registration.create({ data: { memberId: m.id, workshopId: a.id, paymentAmount: 80, paymentReference: 'ABC123', paymentReportedAt: new Date('2026-11-01T10:00:00Z') } });
    await prisma.registration.create({ data: { memberId: m.id, workshopId: b.id, paymentAmount: 50, paymentReportedAt: new Date('2026-12-01T10:00:00Z') } });
    await prisma.registration.create({ data: { memberId: m.id, workshopId: c.id } });
    const rows = (await api().get(`/api/members/${m.id}/workshop-payments`).expect(200)).body;
    expect(rows.map((r: { workshopName: string }) => r.workshopName)).toEqual(['ערב שירה', 'סדנת בישול']);
    expect(rows[1]).toMatchObject({ amount: 80, reference: 'ABC123', workshopId: a.id });
  });

  it('חבר שלא קיים נדחה, ואחות בלי גישה לחברים לא מקבלת', async () => {
    await api().get('/api/members/99999/workshop-payments').expect(404);
    process.env.AUTH_DISABLED = '0';
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const m = await member();
    await api().get(`/api/members/${m.id}/workshop-payments`).set('x-demo-user', String(users.find((u) => u.role === 'FINANCE_MANAGER')!.id)).expect(403);
    await api().get(`/api/members/${m.id}/workshop-payments`).set('x-demo-user', String(users.find((u) => u.role === 'SOCIAL_WORKER')!.id)).expect(200);
  });
});
