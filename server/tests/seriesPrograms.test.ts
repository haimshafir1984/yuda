import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { parseDateOnly } from '../src/lib/dates';
import { resetDb } from './helpers';

/** תכנית סדרה (למשל "החצר של יודית"): תכנית גג, מנוהלת ע"י חבר, והאירועים מסומנים כשייכים אליה */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { process.env.AUTH_DISABLED = '1'; await resetDb(); });
afterEach(() => { process.env.AUTH_DISABLED = '1'; });

const member = () => prisma.member.create({ data: { firstName: 'רות', lastName: 'בדויה', phone: '050-0000001', phoneNormalized: '0500000001', joinDate: parseDateOnly('2026-01-01') } });
const create = (body: object) => api().post('/api/series-programs').send(body);
const event = (name: string, seriesName: string, date: string) =>
  prisma.workshop.create({ data: { kind: 'EVENT', name, format: 'SINGLE', status: 'PUBLISHED', activityType: 'SERIES', seriesName, sessions: { create: { date: parseDateOnly(date) } } } });

describe('תכנית סדרה', () => {
  it('נוצרת עם שם ועם חבר שמנהל אותה', async () => {
    const m = await member();
    const p = (await create({ name: 'החצר של יודית', coordinatorMemberId: m.id }).expect(201)).body;
    expect(p).toMatchObject({ name: 'החצר של יודית', active: true, coordinator: { id: m.id, fullName: 'רות בדויה', phone: '050-0000001' } });
  });

  it('שם ריק, שם כפול או חבר שלא קיים נדחים', async () => {
    await create({ name: '  ' }).expect(400);
    await create({ name: 'סדרה א' }).expect(201);
    await create({ name: 'סדרה א' }).expect(409);
    await create({ name: 'סדרה ב', coordinatorMemberId: 9999 }).expect(404);
  });

  it('דף התכנית מציג את האירועים ששייכים אליה בלבד, לפי תאריך', async () => {
    const p = (await create({ name: 'החצר של יודית' }).expect(201)).body;
    await event('מפגש שני', 'החצר של יודית', '2030-02-01');
    const first = await event('מפגש ראשון', 'החצר של יודית', '2030-01-01');
    const m = await member();
    await prisma.registration.create({ data: { memberId: m.id, workshopId: first.id } });
    await event('של תכנית אחרת', 'סדרה אחרת', '2030-01-05');
    const d = (await api().get(`/api/series-programs/${p.id}`).expect(200)).body;
    expect(d.events.map((e: { name: string }) => e.name)).toEqual(['מפגש ראשון', 'מפגש שני']);
    expect(d.events[0]).toMatchObject({ firstDate: '2030-01-01', participants: 1 });
    const list = (await api().get('/api/series-programs').expect(200)).body;
    expect(list[0]).toMatchObject({ id: p.id, eventsCount: 2 });
  });

  it('שינוי שם מעביר איתו את האירועים, ואפשר להשבית תכנית', async () => {
    const p = (await create({ name: 'שם ישן' }).expect(201)).body;
    const w = await event('מפגש', 'שם ישן', '2030-01-01');
    const upd = (await api().put(`/api/series-programs/${p.id}`).send({ name: 'שם חדש', active: false }).expect(200)).body;
    expect(upd).toMatchObject({ name: 'שם חדש', active: false });
    expect((await prisma.workshop.findUniqueOrThrow({ where: { id: w.id } })).seriesName).toBe('שם חדש');
    expect(upd.events).toHaveLength(1);
  });

  it('הרשאות: אחות בלי גישה, מנהלת כספים צופה בלבד', async () => {
    process.env.AUTH_DISABLED = '0';
    await ensureDefaultUsers();
    const users = await prisma.appUser.findMany();
    const as = (role: string) => String(users.find((u) => u.role === role)!.id);
    await api().get('/api/series-programs').set('x-demo-user', as('NURSE')).expect(403);
    await api().get('/api/series-programs').set('x-demo-user', as('FINANCE_MANAGER')).expect(200);
    await create({ name: 'א' }).set('x-demo-user', as('FINANCE_MANAGER')).expect(403);
    await create({ name: 'א' }).set('x-demo-user', as('WORKSHOP_MANAGER')).expect(201);
  });
});
