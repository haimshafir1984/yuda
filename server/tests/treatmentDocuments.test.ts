import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';

/** נתוני המסמכים להדפסה: הסכם טיפול, הסכם הארכה וטופס ויתור סודיות */
const api = request(createApp());
let memberId = 0;
let treatmentId = 0;
let extensionId = 0;
let intakeId = 0;

beforeAll(async () => {
  const m = await prisma.member.create({
    data: { firstName: 'מסמך', lastName: 'לבדיקה', phone: '050-7770001', phoneNormalized: '0507770001', nationalId: '900007771', gender: 'FEMALE', joinDate: new Date() },
  });
  memberId = m.id;
  const t = await prisma.psychologicalTreatment.create({
    data: { memberId, socialWorker: 'עו"סית לבדיקה', track: 'PRIVATE', status: 'PENDING_CONTRACT', approvedSessions: 24, sessionCost: 350, copayPerSession: 80, startDate: new Date() },
  });
  treatmentId = t.id;
  extensionId = (await prisma.treatmentExtension.create({
    data: { treatmentId, additionalSessions: 10, copayPerSession: 120, yehudaApproval: true, extensionDate: new Date('2026-03-05T00:00:00.000Z') },
  })).id;
  intakeId = (await prisma.treatmentIntake.create({ data: { memberId, socialWorker: 'עו"סית לבדיקה', date: '2026-01-10', format: 'FACE', mentalHealth: 'מידע רגיש' } })).id;
});

afterAll(() => prisma.$disconnect());

describe('מסמכי שפ"ח להדפסה', () => {
  it('הסכם טיפול: פרטי החבר, מכסה, והשתתפות החצר לפי עלות הפגישה', async () => {
    const r = await api.get(`/api/treatments/${treatmentId}/contract`).expect(200);
    expect(r.body).toMatchObject({ memberName: 'מסמך לבדיקה', nationalId: '900007771', socialWorker: 'עו"סית לבדיקה', sessions: 24, copayPerSession: 80, centerPerSession: 270 });
  });

  it('בלי עלות פגישה, או כשהיא נמוכה מההשתתפות, השתתפות החצר נשארת ריקה', async () => {
    for (const sessionCost of [null, 50]) {
      await prisma.psychologicalTreatment.update({ where: { id: treatmentId }, data: { sessionCost } });
      const r = await api.get(`/api/treatments/${treatmentId}/contract`).expect(200);
      expect(r.body.centerPerSession).toBeNull();
    }
    await prisma.psychologicalTreatment.update({ where: { id: treatmentId }, data: { sessionCost: 350 } });
  });

  it('הסכם הארכה: ערכי ההארכה ולא של החוזה הראשון', async () => {
    const r = await api.get(`/api/treatments/${treatmentId}/extensions/${extensionId}/contract`).expect(200);
    expect(r.body).toMatchObject({ sessions: 10, copayPerSession: 120, centerPerSession: 230, date: '2026-03-05' });
  });

  it('הארכה של טיפול אחר, או רשומה שאינה קיימת, מחזירה 404', async () => {
    await api.get(`/api/treatments/${treatmentId + 999}/extensions/${extensionId}/contract`).expect(404);
    await api.get(`/api/treatments/${treatmentId}/extensions/${extensionId + 999}/contract`).expect(404);
    await api.get('/api/treatments/999999/contract').expect(404);
    await api.get('/api/treatment-intakes/999999/waiver-document').expect(404);
  });

  it('טופס ויתור סודיות: רק שם, תעודת זהות ועו"סית, בלי תוכן האינטייק', async () => {
    const r = await api.get(`/api/treatment-intakes/${intakeId}/waiver-document`).expect(200);
    expect(r.body).toEqual({ intakeId, memberName: 'מסמך לבדיקה', nationalId: '900007771', socialWorker: 'עו"סית לבדיקה' });
  });

  it('מי שאין לו גישה לשפ"ח לא מקבל את המסמכים', async () => {
    const { ensureDefaultUsers } = await import('../src/auth/users');
    await ensureDefaultUsers();
    const before = process.env.AUTH_DISABLED;
    process.env.AUTH_DISABLED = '0';
    try {
      for (const role of ['NURSE', 'GENERAL_MANAGER']) {
        const u = await prisma.appUser.findFirstOrThrow({ where: { role, active: true } });
        for (const path of [`/api/treatments/${treatmentId}/contract`, `/api/treatments/${treatmentId}/extensions/${extensionId}/contract`, `/api/treatment-intakes/${intakeId}/waiver-document`]) {
          await api.get(path).set('x-demo-user', String(u.id)).expect(403);
        }
      }
    } finally {
      process.env.AUTH_DISABLED = before;
    }
  });
});
