/** בדיקות רגרסיה לממצאי סקירת האבטחה: עקיפת הרשאה דרך צורת הכתובת, תיבת היוצאות וקישור לשפ"ח */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { areaOfPath, isCanonicalPath } from '../src/auth/permissions';
import { ensureDefaultUsers } from '../src/auth/users';
import { prisma } from '../src/db';
import { areaOfMessage, redactLinks } from '../src/messaging/messageAccess';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

const app = createApp();
const api = () => request(app);
let ids: Record<string, string> = {};
const by = (role: string) => ({ 'x-demo-user': ids[role] });
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const call = (method: Method, path: string, role: string, body: object = {}) => {
  const r = api()[method](`/api${path}`).set(by(role));
  return method === 'get' ? r : r.send(body);
};

let s: { member: number; support: number; health: number; treatment: number; report: number; workshop: number; therapist: number };

beforeEach(async () => {
  process.env.AUTH_DISABLED = '1';
  await resetDb();
  await ensureDefaultTemplates();
  const m = (await api().post('/api/members').send({ firstName: 'אבטחה', lastName: 'בדיקה', phone: '050-7770001' })).body;
  await prisma.memberNote.create({ data: { memberId: m.id, text: 'SECRET-SOCIAL-NOTE' } });
  const sr = async (type: string, subject: string) => (await api().post('/api/service-requests').send({ memberId: m.id, type, subject })).body.id as number;
  const support = await sr('SUPPORT', 'SECRET-SUPPORT-REQUEST');
  const health = await sr('HEALTH', 'פנייה לאחות');
  const th = (await api().post('/api/therapists').send({ fullName: 'SECRET-THERAPIST', type: 'PRIVATE', pricePerSession: 300, email: 'th@example.com' })).body;
  const t = (await api().post('/api/treatments').send({ memberId: m.id, approvedSessions: 10, copayPerSession: 50, socialWorker: 'אורית לביא', yehudaApproval: true, track: 'PRIVATE', therapistId: th.id })).body;
  await api().post(`/api/treatments/${t.id}/sign-demo`);
  const rep = (await api().post(`/api/treatments/${t.id}/reports`).send({ therapistId: th.id, year: 2026, month: 1, sessionsHeld: 4, paidCancellations: 0 })).body;
  await api().post(`/api/treatment-reports/${rep.id}/approve`);
  const w = (await api().post('/api/workshops').send({ kind: 'EVENT', name: 'פעילות של אחר', startDate: '2027-01-01' })).body;
  await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id, answers: [] });
  s = { member: m.id, support, health, treatment: t.id, report: rep.id, workshop: w.id, therapist: th.id };
  await ensureDefaultUsers();
  process.env.AUTH_DISABLED = '0';
  ids = Object.fromEntries((await prisma.appUser.findMany()).map((u) => [u.role, String(u.id)]));
});
afterAll(() => { process.env.AUTH_DISABLED = '1'; });

/** צורות אחרות של אותה כתובת ש-Express מקבל */
const variants = (path: string) => {
  const idAt = /\/(\d+)(?=\/|$)/.exec(path);
  const swap = (replacement: string) => (idAt ? path.slice(0, idAt.index + 1) + replacement + path.slice(idAt.index + 1 + idAt[1].length) : null);
  const n = idAt ? Number(idAt[1]) : 0;
  return [
    `${path}/`,
    path.replace(/\/([a-z])([a-z-]*)$/, (_m, a: string, rest: string) => `/${a.toUpperCase()}${rest}`),
    swap(`0x${n.toString(16)}`),
    swap(`%3${String(n)[0]}${String(n).slice(1)}`),
    swap(`0${n}`),
    swap(`${n}.0`),
    path.replace('/', '//'),
  ].filter((v): v is string => !!v && v !== path);
};

describe('צורת הכתובת לא עוקפת הרשאות', () => {
  it('כל עקיפה של כלל הרשאה נחסמת, בלי לבצע את הפעולה', async () => {
    const cases: [Method, string, string, object?][] = [
      ['get', `/members/${s.member}/notes`, 'GENERAL_MANAGER'],
      ['post', `/members/${s.member}/notes`, 'GENERAL_MANAGER', { text: 'נכתב בעקיפה' }],
      ['get', `/members/${s.member}/complaints`, 'GENERAL_MANAGER'],
      ['get', `/members/${s.member}/care`, 'GENERAL_MANAGER'],
      ['get', `/members/${s.member}/treatments`, 'NURSE'],
      ['get', `/members/${s.member}/service-requests`, 'GENERAL_MANAGER'],
      ['get', `/members/${s.member}/mediations`, 'NURSE'],
      ['get', `/members/${s.member}/family`, 'GENERAL_MANAGER'],
      ['get', `/service-requests/${s.support}`, 'NURSE'],
      ['get', `/service-requests/${s.support}/events`, 'MEDIATOR'],
      ['post', `/service-requests/${s.support}/notes`, 'NURSE', { text: 'נכתב בעקיפה' }],
      ['get', `/workshops/${s.workshop}/registrations`, 'PROGRAM_COORDINATOR'],
      ['get', '/access-log', 'LEAD_SOCIAL_WORKER'],
      ['get', '/users', 'LEAD_SOCIAL_WORKER'],
      ['patch', `/treatment-reports/${s.report}/payment`, 'SOCIAL_WORKER', { therapistPaymentStatus: 'PAID' }],
      ['post', '/therapists', 'SOCIAL_WORKER', { fullName: 'מטפל פיקטיבי', type: 'PRIVATE', pricePerSession: 1 }],
      ['put', `/therapists/${s.therapist}`, 'SOCIAL_WORKER', { fullName: 'שם אחר', type: 'PRIVATE', pricePerSession: 1 }],
      ['put', '/therapist-reports/smat-contact', 'SOCIAL_WORKER', { email: 'attacker@example.com' }],
      ['put', '/workshop-settings', 'PROGRAM_COORDINATOR', { reminderTime: '03:00' }],
    ];
    const counts = async () => JSON.stringify([await prisma.memberNote.count(), await prisma.serviceRequestEvent.count(), await prisma.therapist.findMany({ select: { fullName: true } }), await prisma.appSetting.findMany({ select: { key: true, value: true } })]);
    const before = await counts();
    for (const [method, path, role, body] of cases) {
      expect((await call(method, path, role, body)).status, `${role} ${method} ${path}`).toBe(403);
      for (const variant of variants(path)) {
        const res = await call(method, variant, role, body);
        expect([403, 404], `${role} ${method} ${variant} -> ${res.status}`).toContain(res.status);
        expect(JSON.stringify(res.body)).not.toMatch(/SECRET|050-7770001/);
      }
    }
    expect(await counts()).toBe(before);
    expect((await prisma.treatmentMonthlyReport.findUniqueOrThrow({ where: { id: s.report } })).therapistPaymentStatus).toBe('ACCOUNTING');
  });

  it('רשומה שלא קיימת נחסמת לתפקידים עם היקף מוגבל', async () => {
    expect((await call('get', '/service-requests/999999', 'NURSE')).status).toBe(404);
    expect((await call('get', '/registrations/999999', 'PROGRAM_COORDINATOR')).status).toBe(403);
    expect((await call('get', '/workshops/999999/registrations', 'PROGRAM_COORDINATOR')).status).toBe(403);
  });

  it('תת-נתיב בכרטיס חבר בלי כלל מפורש נחסם', () => {
    expect(areaOfPath('/members/1')).toBe('members');
    expect(areaOfPath('/members/1/something-new')).toBeNull();
  });

  it('כל נתיב רשום בשרת (אחרי אכיפת ההרשאות) בצורה תקנית ויש לו כלל', () => {
    interface Layer { name: string; regexp: RegExp; route?: { path: string | RegExp }; handle: { stack?: Layer[] } }
    const stack = (app as unknown as { _router: { stack: Layer[] } })._router.stack;
    const start = stack.findIndex((l) => l.name === 'requireAccess');
    expect(start).toBeGreaterThan(0);
    const paths: string[] = [];
    for (const layer of stack.slice(start + 1)) {
      if (!layer.handle.stack) continue;
      const prefix = String(layer.regexp).includes('\\/members') ? '/members' : '';
      for (const inner of layer.handle.stack) {
        if (typeof inner.route?.path !== 'string') continue;
        const full = `${prefix}${inner.route.path === '/' && prefix ? '' : inner.route.path}`;
        paths.push(full.replace(':kind', 'START').replace(/:[A-Za-z]+/g, '1'));
      }
    }
    expect(paths.length).toBeGreaterThan(150);
    expect(paths.filter((p) => !isCanonicalPath(p) || areaOfPath(p) === null)).toEqual([]);
  });
});

describe('תיבת היוצאות', () => {
  it('מנהל כללי לא רואה הודעות טיפוליות או הודעות שאין לדעת את מקורן, וגם לא שולח אותן מחדש', async () => {
    await prisma.outboxMessage.create({ data: { memberId: s.member, channel: 'SMS', body: 'הודעה ידנית עם תוכן רגיש', relatedType: 'MANUAL', status: 'FAILED', toAddress: '0507770001' } });
    const all = await prisma.outboxMessage.findMany();
    expect(all.some((m) => m.templateKey?.startsWith('treatment.'))).toBe(true);
    const gm = (await call('get', '/messages/outbox?limit=500', 'GENERAL_MANAGER')).body as { id: number; templateKey: string | null; body: string }[];
    expect(gm.length).toBeGreaterThan(0); // אישור ההרשמה לאירוע
    expect(gm.every((m) => /^(registration|workshop|intake)\./.test(m.templateKey ?? ''))).toBe(true);
    expect(JSON.stringify(gm)).not.toMatch(/SECRET|השתתפות עצמית|רגיש/);
    for (const hidden of all.filter((m) => !gm.some((x) => x.id === m.id))) {
      expect((await call('post', `/messages/outbox/${hidden.id}/resend`, 'GENERAL_MANAGER')).status).toBe(404);
    }
    const lead = (await call('get', '/messages/outbox?limit=500', 'LEAD_SOCIAL_WORKER')).body as unknown[];
    expect(lead.length).toBe(all.length);
  });

  it('הסיווג נכשל לכיוון המחמיר, ותבנית טיפולית נשארת טיפולית', () => {
    const area = (templateKey: string | null, relatedType: string | null, candidateId: number | null = null) => areaOfMessage({ templateKey, relatedType, candidateId });
    expect(area('treatment.paused.member', 'WORKSHOP')).toBe('treatments');
    expect(area('therapist.report.request', null)).toBe('treatments');
    expect(area(null, 'MANUAL')).toBe('socialWork');
    expect(area('something.new', null)).toBe('socialWork');
    expect(area('registration.confirmed', 'REGISTRATION')).toBe('workshops');
    expect(area(null, null, 5)).toBe('intake');
  });

  it('במצב אמיתי קישורים אישיים מוסתרים מכולם', () => {
    const body = 'א https://x.org/therapist-report/AbCdEf0123456789xyz ב /treatment-feedback/AbCdEf0123456789xyz ג /rsvp/AbCdEf0123456789xyz';
    expect(redactLinks(body)).toBe(body); // בהדגמה נשאר
    process.env.AUTH_MODE = 'real';
    try {
      expect(redactLinks(body)).not.toContain('AbCdEf0123456789xyz');
    } finally {
      delete process.env.AUTH_MODE;
    }
  });
});

describe('פנייה לא פותחת דלת לאזור השפ"ח', () => {
  it('אחות לא מקשרת תיק טיפול ולא רואה אותו, גם אם כבר קושר', async () => {
    const link = (role: string) => call('post', `/service-requests/${s.health}/link-treatment`, role, { treatmentId: s.treatment });
    expect((await link('NURSE')).status).toBe(403);
    expect(await prisma.serviceRequestTreatment.count()).toBe(0);
    expect((await link('LEAD_SOCIAL_WORKER')).status).toBe(200);
    const nurse = await call('get', `/service-requests/${s.health}/related`, 'NURSE');
    expect(nurse.body).toEqual({ socialProcesses: [], treatments: [] });
    expect(JSON.stringify((await call('get', `/service-requests/${s.health}/related`, 'LEAD_SOCIAL_WORKER')).body)).toContain('SECRET-THERAPIST');
  });
});
