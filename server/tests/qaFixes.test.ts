import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { notFound } from '../src/errors';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** תקלות תצוגה וניסוח מבדיקת הדפדפן */
const app = createApp();
const api = () => request(app);

beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

describe('"לא נמצא" לפי מין דקדוקי', () => {
  it.each(['הסדנה', 'ההזמנה', 'ההרשמה', 'הפעילות', 'התכנית', 'שורת ההוצאה', 'הרשומה ברשימת ההמתנה', 'ההוצאה הקבועה'])('%s לא נמצאה', (what) => {
    expect(notFound(what).message).toBe(`${what} לא נמצאה`);
  });
  it.each(['החבר', 'המפגש', 'הקובץ', 'כרטיס הגישור', 'תהליך השפ"ח', 'מפגש ההורים'])('%s לא נמצא', (what) => {
    expect(notFound(what).message).toBe(`${what} לא נמצא`);
  });
});

describe('הודעת הגבלה לפעילות מסוימת', () => {
  it.each([['EVENT', 'החבר מוגבל מהרשמה לאירוע זה'], ['WORKSHOP', 'החבר מוגבל מהרשמה לסדנה זו']])('%s', async (kind, message) => {
    const member = (await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'מוגבל', phone: '050-7770100' }).expect(201)).body;
    const w = (await api().post('/api/workshops').send({ kind, name: 'פעילות בדויה', startDate: addDays(todayDateOnly(), 7), startTime: '10:00' }).expect(201)).body;
    await api().post(`/api/members/${member.id}/restrictions`).send({ workshopId: w.id }).expect(201);
    const res = await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: member.id }).expect(403);
    expect(res.body.error.message).toBe(message);
  });
});

describe('הזמנה לפגישה אישית שהמועד שלה נקבע בידי הרכז', () => {
  it('מסומנת כנקבעה ידנית, בלי לרשום תגובה של המועמד', async () => {
    const s = (await api().post('/api/intake/sessions').send({ date: addDays(todayDateOnly(), 10), startTime: '18:00' }).expect(201)).body;
    const id = (await api().post('/api/public/join').send({ firstName: 'בדוי', lastName: 'מועמד', birthDate: '2000-05-05', phone: '0507770101' }).expect(201)).body.id as number;
    const card = async () => (await api().get(`/api/intake/candidates/${id}`).expect(200)).body;
    await api().post(`/api/intake/candidates/${id}/invite-group`).expect(200);
    const token = (await card()).invitations[0].link.split('/').pop();
    await api().post(`/api/public/invitations/${token}/respond`).send({ choice: String(s.id) }).expect(200);
    await prisma.interviewSession.update({ where: { id: s.id }, data: { date: parseDateOnly(todayDateOnly()) } });
    const signup = await prisma.interviewSignup.findFirstOrThrow({ where: { candidateId: id } });
    const slot = `${addDays(todayDateOnly(), 5)}T10:00`;
    await api().post(`/api/intake/signups/${signup.id}/decision`).send({ decision: 'PERSONAL', slots: [slot] }).expect(200);
    const personal = async () => (await card()).invitations.find((i: { kind: string }) => i.kind === 'PERSONAL');
    expect(await personal()).toMatchObject({ response: null, scheduledByStaff: false });
    await api().post(`/api/intake/candidates/${id}/meeting`).send({ scheduledAt: slot }).expect(200);
    expect(await personal()).toMatchObject({ response: null, respondedAt: null, scheduledByStaff: true });
  });
});
