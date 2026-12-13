import nodemailer from 'nodemailer';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { sendToMember } from '../src/messaging/messageService';
import { demoProvider, setProvider } from '../src/messaging/provider';
import { createMailProvider, mailConfig, MailConfig } from '../src/messaging/mailProvider';
import { ensureDefaultTemplates } from '../src/messaging/templates';
import { resetDb } from './helpers';

/** שליחת מייל אמיתית (SMTP). בבדיקות לא יוצא דבר: התעבורה מוחלפת */
const app = createApp();
const api = () => request(app);

const config = (over: Partial<MailConfig> = {}): MailConfig => ({
  host: 'smtp.example.org', port: 465, user: 'office@example.org', pass: 'x', fromName: 'ארגון לדוגמה',
  replyTo: null, allow: ['me@example.org'], allowAll: false, insteadOfSms: false, ...over,
});

interface Sent { from: string; to: string; subject: string; text: string; html: string }
let sent: Sent[] = [];
const use = (over: Partial<MailConfig> = {}, fail?: string) => {
  const json = nodemailer.createTransport({ jsonTransport: true });
  setProvider(createMailProvider(config(over), {
    async sendMail(mail) {
      if (fail) throw new Error(fail);
      const info = await json.sendMail(mail);
      const m = JSON.parse(String(info.message));
      sent.push({ from: m.from.address, to: m.to[0].address, subject: m.subject, text: m.text, html: m.html });
      return info;
    },
  }));
};

let seq = 0;
const mkMember = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const r = await api().post('/api/members').send({ firstName: 'דנה', lastName: `מייל${seq}`, phone: `054-71000${String(seq).padStart(2, '0')}`, gender: 'FEMALE', birthYear: 1960, preferredChannel: 'EMAIL', email: 'me@example.org', ...over });
  expect(r.status).toBe(201);
  return r.body as { id: number };
};
const send = (memberId: number) => sendToMember({ memberId, templateKey: 'scholarship.reminder', vars: { מחזור: 'א <ב>', קישור: 'https://example.org/x' } });

beforeEach(async () => {
  await resetDb();
  await ensureDefaultTemplates();
  sent = [];
});
afterEach(() => setProvider(demoProvider));

describe('הגדרות המייל', () => {
  it('בלי משתמש וסיסמה אין שליחה אמיתית', () => {
    expect(mailConfig({})).toBeNull();
    expect(mailConfig({ SMTP_USER: 'office@example.org' })).toBeNull();
  });

  it('ברירות מחדל: Gmail, ואף אחד לא מקבל עד שמגדירים מי מותר', () => {
    const c = mailConfig({ SMTP_USER: 'office@example.org', SMTP_PASS: 'abcd efgh ijkl mnop' })!;
    expect(c).toMatchObject({ host: 'smtp.gmail.com', port: 465, pass: 'abcdefghijklmnop', allow: [], allowAll: false });
  });

  it('פתיחה לכולם (*) תקפה רק במצב אמיתי, כי ההדגמה פתוחה בלי סיסמה', () => {
    const env = { SMTP_USER: 'office@example.org', SMTP_PASS: 'x', MAIL_ALLOWLIST: ' Me@Example.org , *' };
    expect(mailConfig(env)).toMatchObject({ allow: ['me@example.org'], allowAll: false });
    expect(mailConfig({ ...env, AUTH_MODE: 'real' })!.allowAll).toBe(true);
  });
});

describe('שליחה', () => {
  it('מייל לנמען מותר נשלח, עם נוסח מימין לשמאל ובלי HTML מהנתונים', async () => {
    use();
    const row = await send((await mkMember()).id);
    expect(row).toMatchObject({ status: 'SENT', provider: 'smtp' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: 'office@example.org', to: 'me@example.org' });
    expect(sent[0].html).toContain('dir="rtl"');
    expect(sent[0].html).toContain('א &lt;ב&gt;');
  });

  it('נמען שלא ברשימה, או יותר מכתובת אחת: לא נשלח, ולא מנסים שוב', async () => {
    use();
    const other = await send((await mkMember({ email: 'other@example.org' })).id);
    expect(other).toMatchObject({ status: 'SKIPPED', attempts: 0 });
    expect(other!.error).toContain('MAIL_ALLOWLIST');
    use({ allowAll: true });
    const id = (await mkMember()).id;
    await prisma.member.update({ where: { id }, data: { email: 'a@example.org, b@example.org' } });
    expect((await send(id))!.status).toBe('SKIPPED');
    expect(sent).toHaveLength(0);
  });

  it('SMS נשאר בתיבת היוצאות ולא מסומן כנשלח', async () => {
    use();
    const row = await send((await mkMember({ preferredChannel: 'SMS' })).id);
    expect(row).toMatchObject({ channel: 'SMS', status: 'SKIPPED' });
    expect(row!.error).toContain('SMS');
  });

  it('עם MAIL_INSTEAD_OF_SMS, חבר בערוץ SMS שיש לו מייל מקבל במייל', async () => {
    use({ insteadOfSms: true });
    const row = await send((await mkMember({ preferredChannel: 'SMS' })).id);
    expect(row).toMatchObject({ channel: 'EMAIL', status: 'SENT' });
  });

  it('כשל בשרת המייל נרשם כ"נכשלה"', async () => {
    use({}, 'Invalid login');
    expect(await send((await mkMember()).id)).toMatchObject({ status: 'FAILED', error: 'Invalid login', attempts: 1 });
  });
});
