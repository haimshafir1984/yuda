import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { addDays, parseDateOnly, todayDateOnly } from '../src/lib/dates';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** השלמות מול האפיון בקבלת חברים */
const app = createApp();
const api = () => request(app);
let seq = 0;

beforeEach(async () => { await resetDb(); await ensureDefaultTemplates(); });

const join = async () => {
  seq += 1;
  return (await api().post('/api/public/join').send({ firstName: 'בדוי', lastName: `מועמד${seq}`, birthDate: '2000-05-05', phone: `05077700${String(seq).padStart(2, '0')}` }).expect(201)).body.id as number;
};
const card = async (id: number) => (await api().get(`/api/intake/candidates/${id}`).expect(200)).body;

/** מועמד שהשתבץ. past: הראיון כבר היום */
async function signedUp(past = true) {
  const s = (await api().post('/api/intake/sessions').send({ date: addDays(todayDateOnly(), 10), startTime: '18:00' }).expect(201)).body;
  const id = await join();
  await api().post(`/api/intake/candidates/${id}/invite-group`).expect(200);
  const token = (await card(id)).invitations[0].link.split('/').pop();
  await api().post(`/api/public/invitations/${token}/respond`).send({ choice: String(s.id) }).expect(200);
  if (past) await prisma.interviewSession.update({ where: { id: s.id }, data: { date: parseDateOnly(todayDateOnly()) } });
  const signup = await prisma.interviewSignup.findFirstOrThrow({ where: { candidateId: id } });
  return { id, signupId: signup.id };
}
const attend = (signupId: number, attended: boolean) => api().post(`/api/intake/signups/${signupId}/attendance`).send({ attended }).expect(200);

describe('"לא הגיע" בנוכחות מעביר ל"באוויר"', () => {
  it('מעביר, ותיקון ל"הגיע" מחזיר', async () => {
    const { id, signupId } = await signedUp();
    await attend(signupId, false);
    expect(await card(id)).toMatchObject({ status: 'AIR', outcomeCode: 'SIGNED_NOT_ATTENDED' });
    await attend(signupId, true);
    expect(await card(id)).toMatchObject({ status: 'INVITED_GROUP', outcomeCode: null });
  });

  it('לפני יום הראיון הסימון לא משנה סטטוס', async () => {
    const { id, signupId } = await signedUp(false);
    await attend(signupId, false);
    expect((await card(id)).status).toBe('INVITED_GROUP');
  });

  it('"הגיע" לא מחזיר מועמד שהגיע ל"באוויר" מסיבה אחרת', async () => {
    const { id, signupId } = await signedUp();
    await prisma.candidate.update({ where: { id }, data: { status: 'AIR', outcomeCode: 'INVITED_NOT_SIGNED' } });
    await attend(signupId, true);
    expect((await card(id)).status).toBe('AIR');
  });
});

describe('דחייה בסינון', () => {
  it('ההודעה עם הסיבה נשלחת תמיד, גם אם הבקשה מנסה לבטל', async () => {
    const id = await join();
    await api().post(`/api/intake/candidates/${id}/reject`).send({ reason: 'OTHER', note: 'סיבת בדיקה', sendMessage: false }).expect(200);
    const msg = await prisma.outboxMessage.findFirstOrThrow({ where: { candidateId: id, templateKey: 'intake.rejected.screening' } });
    expect(msg.body).toContain('סיבת בדיקה');
  });
});

describe('תאריך קיום הפגישה האישית', () => {
  const scheduled = async () => {
    const { id, signupId } = await signedUp();
    await api().post(`/api/intake/signups/${signupId}/decision`).send({ decision: 'PERSONAL', slots: [`${addDays(todayDateOnly(), 5)}T10:00`] }).expect(200);
    await api().post(`/api/intake/candidates/${id}/meeting`).send({ scheduledAt: `${addDays(todayDateOnly(), 5)}T10:00` }).expect(200);
    return id;
  };

  it('אפשר להזין תאריך עבר, ולא תאריך עתידי או לא תקין', async () => {
    const id = await scheduled();
    for (const heldAt of [addDays(todayDateOnly(), 1), 'אתמול', '2026-13-45']) await api().post(`/api/intake/candidates/${id}/meeting/held`).send({ heldAt }).expect(400);
    await api().post(`/api/intake/candidates/${id}/meeting/held`).send({ heldAt: addDays(todayDateOnly(), -2) }).expect(200);
    expect((await card(id)).meetings[0].heldAt.slice(0, 10)).toBe(addDays(todayDateOnly(), -2));
  });
});
