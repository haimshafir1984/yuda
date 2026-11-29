import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { todayDateOnly } from '../src/lib/dates';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { backgroundTick } from '../src/messaging/scheduler';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import '../src/services/therapistReportService';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let seq = 0;
let dir = '';

const PDF = Buffer.from('%PDF-1.4\n%test file\n');
const upload = (url: string, data: Buffer = PDF) => api().post(url).set('Content-Type', 'application/octet-stream').send(data);

const mkMember = async () => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'מאיה', lastName: `טיפול${seq}`, phone: `050-30000${String(seq).padStart(2, '0')}` });
  expect(r.status).toBe(201);
  return r.body as { id: number };
};
const mkTherapist = async (type = 'PRIVATE') => (await api().post('/api/therapists').send({ fullName: `מטפל ${++seq}`, type, pricePerSession: 300, email: `t${seq}@example.com` })).body as { id: number; fullName: string };
const mkTreatment = async (over: Record<string, unknown> = {}) => {
  const m = await mkMember();
  const r = await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 20, copayPerSession: 50, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE', ...over });
  expect(r.status).toBe(201);
  return r.body as { id: number; status: string; memberId: number };
};
const activate = async (id: number) => {
  const r = await upload(`/api/treatments/${id}/signed-contract?name=contract.pdf`);
  expect(r.status).toBe(200);
  return r.body;
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-uploads-'));
  process.env.UPLOADS_DIR = dir;
});
afterAll(() => {
  delete process.env.UPLOADS_DIR;
  process.env.AUTH_DISABLED = '1';
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  setProvider(demoProvider);
});

describe('קבצים וחוזה חתום', () => {
  it('מתקבלים רק PDF/PNG/JPG לפי התוכן; השם בדיסק אקראי; הורדה כקובץ מצורף', async () => {
    const t = await mkTreatment({ therapistId: (await mkTherapist()).id });
    const fake = await upload(`/api/treatments/${t.id}/files?category=SOCIAL_REPORT&name=evil.pdf`, Buffer.from('<html><script>alert(1)</script>'));
    expect(fake.status).toBe(415);
    const big = await upload(`/api/treatments/${t.id}/files?category=SOCIAL_REPORT&name=big.pdf`, Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]));
    expect(big.status).toBe(413);
    const ok = await upload(`/api/treatments/${t.id}/files?category=SOCIAL_REPORT&name=${encodeURIComponent('../../דוח "סוציאלי".pdf')}`);
    expect(ok.status).toBe(201);
    expect(ok.body.name).toBe('דוח סוציאלי.pdf');
    const stored = (await prisma.fileAsset.findUniqueOrThrow({ where: { id: ok.body.id } })).storedName;
    expect(stored).toMatch(/^[0-9a-f]{48}\.pdf$/);
    expect(fs.readdirSync(dir)).toContain(stored);
    const down = await api().get(`/api/files/${ok.body.id}/download`);
    expect(down.status).toBe(200);
    expect(down.headers['content-disposition']).toMatch(/^attachment;/);
    expect(down.headers['x-content-type-options']).toBe('nosniff');
  });

  it('העלאת חוזה חתום מפעילה את הטיפול ופותחת משימת מעקב בעוד שבוע', async () => {
    const t = await mkTreatment({ therapistId: (await mkTherapist()).id });
    expect(t.status).toBe('PENDING_CONTRACT');
    expect((await activate(t.id)).status).toBe('ACTIVE');
    const task = await prisma.treatmentTask.findFirstOrThrow({ where: { treatmentId: t.id } });
    expect(task.title).toContain('פגישה ראשונה');
    expect(Math.round((task.dueDate!.getTime() - Date.parse(todayDateOnly())) / 86_400_000)).toBe(7);
    expect((await upload(`/api/treatments/${t.id}/signed-contract?name=again.pdf`)).status).toBe(409);
  });

  it('בסמט החתימה קודמת לשיוך מטפל; בפרטי בלי מטפל אי אפשר להפעיל', async () => {
    const smat = await mkTreatment({ track: 'SMAT', smatReferralDate: todayDateOnly() });
    expect(smat.status).toBe('PENDING_THERAPIST');
    expect((await activate(smat.id)).status).toBe('ACTIVE');
    const priv = await mkTreatment();
    expect((await upload(`/api/treatments/${priv.id}/signed-contract?name=c.pdf`)).status).toBe(409);
  });
});

describe('אינטייק', () => {
  it('נוצר כ"ממתין", מציג פרטים חסרים, ומתחבר לכרטיס שפ"ח של אותו חבר בלבד', async () => {
    const m = await mkMember();
    const created = await api().post('/api/treatment-intakes').send({ memberId: m.id, socialWorker: 'אורית לביא', date: todayDateOnly(), format: 'ZOOM', referralReason: 'סיבה', rehabBasket: false });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'PENDING', treatmentId: null, rehabBasket: false, niDisability: null });
    expect(created.body.missingMemberFields).toContain('תעודת זהות');
    const waiver = await upload(`/api/treatment-intakes/${created.body.id}/waiver?name=w.pdf`);
    expect(waiver.body.files[0].category).toBe('INTAKE_WAIVER');

    const other = await mkMember();
    const wrong = await api().post('/api/treatments').send({ memberId: other.id, intakeId: created.body.id, approvedSessions: 10, copayPerSession: 0, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE' });
    expect(wrong.body.error.code).toBe('INTAKE_NOT_AVAILABLE');
    expect(await prisma.psychologicalTreatment.count()).toBe(0); // הטרנזקציה בוטלה

    const t = await api().post('/api/treatments').send({ memberId: m.id, intakeId: created.body.id, approvedSessions: 10, copayPerSession: 0, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE' });
    expect(t.status).toBe(201);
    expect((await api().get(`/api/treatment-intakes/${created.body.id}`)).body.intake).toMatchObject({ status: 'CONNECTED', treatmentId: t.body.id });
    expect((await api().get(`/api/treatments/${t.body.id}/files`)).body).toHaveLength(1);
    expect((await api().post(`/api/treatment-intakes/${created.body.id}/status`).send({ status: 'NOT_APPROVED' })).status).toBe(409);
  });
});

describe('דוח מטפל בקישור', () => {
  const tokenFor = async (kind: string) => (await prisma.therapistReportRequest.findFirstOrThrow({ where: { kind } })).token;

  it('בקשה אחת לכל מטפל, שליחה אחת, והדוח ממתין לאישור עם משימה לעו"סית', async () => {
    const therapist = await mkTherapist();
    const a = await mkTreatment({ therapistId: therapist.id });
    const b = await mkTreatment({ therapistId: therapist.id });
    await mkTreatment({ therapistId: therapist.id }); // לא פעיל: לא נכלל
    await activate(a.id);
    await activate(b.id);
    const send = () => api().post('/api/therapist-reports/send').send({ year: 2026, month: 11 });
    expect((await send()).body).toMatchObject({ created: 1, notSent: 0 });
    expect((await send()).body.created).toBe(0);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'therapist.report.request' } })).toBe(1);

    const token = await tokenFor('PRIVATE');
    const url = `/api/public/therapist-report/${token}`;
    const form = (await api().get(url)).body;
    expect(form.patients).toHaveLength(2);
    expect(Object.keys(form.patients[0]).sort()).toEqual(['alreadyReported', 'name', 'therapistName', 'treatmentId']);
    const file = await upload(`${url}/files?name=bill.pdf`);
    const rows = [{ treatmentId: a.id, sessionsHeld: 2, paidCancellations: 1, notes: 'מבקש שיחה', fileId: file.body.id }, { treatmentId: b.id, sessionsHeld: 4, paidCancellations: 0 }];
    expect((await api().post(url).send({ rows: rows.slice(0, 1) })).status).toBe(400); // חסר מטופל
    expect((await api().post(url).send({ rows })).status).toBe(201);
    expect((await api().post(url).send({ rows })).body.error.code).toBe('ALREADY_SUBMITTED');
    expect((await upload(`${url}/files?name=late.pdf`)).status).toBe(409);

    const board = (await api().get('/api/therapist-reports')).body;
    expect(board.waitingApproval).toHaveLength(2);
    expect(board.waitingApproval.find((w: { treatmentId: number }) => w.treatmentId === a.id)).toMatchObject({ lowSessions: true, notes: 'מבקש שיחה', paymentRequestFileId: file.body.id });
    expect(await prisma.treatmentTask.count({ where: { title: { startsWith: 'לבדוק ולאשר דוח מטפל' } } })).toBe(2);
    // רק אחרי אישור הפגישות נספרות
    expect((await api().get(`/api/treatments/${a.id}`)).body.heldSessions).toBe(0);
    const report = board.waitingApproval.find((w: { treatmentId: number }) => w.treatmentId === a.id);
    await api().post(`/api/treatment-reports/${report.reportId}/approve`);
    expect((await api().get(`/api/treatments/${a.id}`)).body.heldSessions).toBe(2);
  });

  it('אי אפשר לדווח על מטופל של מטפל אחר, או לצרף קובץ שלא הועלה בדוח הזה', async () => {
    const [t1, t2] = [await mkTherapist(), await mkTherapist()];
    const mine = await mkTreatment({ therapistId: t1.id });
    const other = await mkTreatment({ therapistId: t2.id });
    await activate(mine.id);
    await activate(other.id);
    await api().post('/api/therapist-reports/send').send({ year: 2026, month: 11 });
    const token = (await prisma.therapistReportRequest.findFirstOrThrow({ where: { therapistId: t1.id } })).token;
    const url = `/api/public/therapist-report/${token}`;
    expect((await api().post(url).send({ rows: [{ treatmentId: other.id, sessionsHeld: 4, paidCancellations: 0 }] })).body.error.code).toBe('NOT_YOURS');
    const foreign = await prisma.fileAsset.findFirstOrThrow({ where: { treatmentId: other.id } });
    expect((await api().post(url).send({ rows: [{ treatmentId: mine.id, sessionsHeld: 4, paidCancellations: 0, fileId: foreign.id }] })).body.error.code).toBe('BAD_FILE');
  });

  it('בסמט: בקשה אחת לאיש הקשר, ושם מטפל בכל שורה', async () => {
    await api().put('/api/therapist-reports/smat-contact').send({ name: 'רכזת סמט', email: 'smat@example.com', phone: '' });
    const smat = await mkTreatment({ track: 'SMAT', therapistId: (await mkTherapist('SMAT')).id });
    await activate(smat.id);
    await api().post('/api/therapist-reports/send').send({ year: 2026, month: 11 });
    expect((await prisma.outboxMessage.findFirstOrThrow({ where: { templateKey: 'therapist.report.request' } })).toAddress).toBe('smat@example.com');
    const url = `/api/public/therapist-report/${await tokenFor('SMAT')}`;
    const row = { treatmentId: smat.id, sessionsHeld: 4, paidCancellations: 0 };
    expect((await api().post(url).send({ rows: [row] })).status).toBe(400);
    expect((await api().post(url).send({ rows: [{ ...row, therapistName: 'דנה מסמט' }] })).status).toBe(201);
    expect((await api().get('/api/therapist-reports')).body.waitingApproval[0].therapist).toBe('דנה מסמט');
  });

  it('השליחה האוטומטית רצה ב-1 לחודש בלבד, ופעם אחת', async () => {
    const t = await mkTreatment({ therapistId: (await mkTherapist()).id });
    await activate(t.id);
    await backgroundTick(new Date(2026, 11, 2, 9, 0));
    expect(await prisma.therapistReportRequest.count()).toBe(0);
    await backgroundTick(new Date(2026, 11, 1, 9, 0));
    await backgroundTick(new Date(2026, 11, 1, 9, 1));
    expect(await prisma.therapistReportRequest.findMany()).toMatchObject([{ year: 2026, month: 11 }]);
    expect(await prisma.outboxMessage.count({ where: { templateKey: 'therapist.report.request' } })).toBe(1);
  });
});

describe('הרשאות', () => {
  it('קבצים, אינטייק ודוחות מטפלים: רק למי שיש גישה לשפ"ח', async () => {
    const t = await mkTreatment({ therapistId: (await mkTherapist()).id });
    await activate(t.id);
    const file = await prisma.fileAsset.findFirstOrThrow();
    await ensureDefaultUsers();
    process.env.AUTH_DISABLED = '0';
    const users = await prisma.appUser.findMany();
    const by = (role: string) => ({ 'x-demo-user': String(users.find((u) => u.role === role)!.id) });
    for (const role of ['GENERAL_MANAGER', 'FINANCE_MANAGER', 'WORKSHOP_MANAGER', 'MEDIATOR', 'NURSE', 'IDENTITY_COORDINATOR', 'PROGRAM_COORDINATOR', 'INTAKE_COORDINATOR']) {
      for (const url of [`/api/files/${file.id}/download`, '/api/treatment-intakes', '/api/therapist-reports']) expect((await api().get(url).set(by(role))).status, `${role} ${url}`).toBe(403);
    }
    expect((await api().get(`/api/files/${file.id}/download`)).status).toBe(401);
    expect((await api().get(`/api/files/${file.id}/download`).set(by('SOCIAL_WORKER'))).status).toBe(200);
    expect((await api().put('/api/therapist-reports/smat-contact').set(by('SOCIAL_WORKER')).send({ name: 'x' })).status).toBe(403);
    process.env.AUTH_DISABLED = '1';
  });
});
