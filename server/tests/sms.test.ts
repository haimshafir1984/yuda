import { beforeAll, describe, expect, it, vi } from 'vitest';
import { demoProvider } from '../src/messaging/provider';
import { createSmsProvider, smsConfig } from '../src/messaging/smsProvider';
import { resetDb } from './helpers';

beforeAll(() => resetDb());

const env = { TEXTME_TOKEN: 't', TEXTME_USERNAME: 'u', SMS_SENDER: 'Hachatzer' };
const answer = (status: number) => vi.fn(async () => new Response(JSON.stringify({ status })));
const provider = (extra: Record<string, string>, http = answer(0)) => ({ http, p: createSmsProvider(smsConfig({ ...env, ...extra })!, demoProvider, http as unknown as typeof fetch) });
const sms = (to = '052-000-0000') => ({ channel: 'SMS' as const, to, subject: null, body: 'שלום' });

describe('SMS דרך TextMe', () => {
  it('חסום כברירת מחדל: אין שום פנייה ל-TextMe, ומייל ממשיך כרגיל', async () => {
    for (const mode of ['', 'off', 'LIVE']) {
      const { p, http } = provider({ SMS_MODE: mode, SMS_ALLOWLIST: '0520000000' });
      await expect(p.send(sms())).rejects.toThrow('חסומה');
      await p.send({ channel: 'EMAIL', to: 'a@example.org', subject: null, body: 'x' });
      expect(http).not.toHaveBeenCalled();
    }
    expect(smsConfig({})).toBeNull();
  });

  it('מצב בדיקה פונה רק לכתובת הבדיקה, ולא נחשב כנשלח', async () => {
    const { p, http } = provider({ SMS_MODE: 'test' });
    await expect(p.send(sms())).rejects.toThrow('לא נשלחה');
    expect(http).toHaveBeenCalledWith('https://my.textme.co.il/api/test', expect.anything());
  });

  it('שליחה אמיתית רק למספר מורשה, עם כוכבית רק במצב real', async () => {
    const { p, http } = provider({ SMS_MODE: 'live', SMS_ALLOWLIST: '052-0000000,*' });
    await expect(p.send(sms('0531111111'))).rejects.toThrow('SMS_ALLOWLIST');
    expect(http).not.toHaveBeenCalled();
    await p.send(sms());
    expect(http).toHaveBeenCalledWith('https://my.textme.co.il/api', expect.anything());
  });

  it('מכסה יומית, ודחייה של TextMe', async () => {
    await expect(provider({ SMS_MODE: 'live', SMS_ALLOWLIST: '0520000000', SMS_DAILY_LIMIT: '0' }).p.send(sms())).rejects.toThrow('מכסת');
    await expect(provider({ SMS_MODE: 'live', SMS_ALLOWLIST: '0520000000' }, answer(515)).p.send(sms())).rejects.toThrow('515');
  });
});
