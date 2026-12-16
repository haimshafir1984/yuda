import { prisma } from '../db';
import { canSeeMessage, redactLinks } from './messageAccess';
import { AppError, notFound } from '../errors';
import { channelFor, getProvider, NotSent } from './provider';
import { renderText, TemplateKey } from './templates';

export const MAX_ATTEMPTS = 3;

export interface SendInput {
  memberId: number;
  templateKey: TemplateKey;
  vars: Record<string, string | number | null | undefined>;
  related?: { type: string; id: number };
  /** נוסח שהוגדר לפעילות במקום נוסח התבנית */
  bodyOverride?: string;
  /** שורה שמתווספת אם הקישור שבה לא מופיע כבר בגוף ההודעה */
  appendLine?: string;
  /** כופה ערוץ, בלי קשר להעדפת החבר (שובר דיגיטלי נשלח במייל) */
  channel?: 'EMAIL';
}

const withLine = (body: string, line?: string) => {
  if (!line) return body;
  const link = line.slice(line.lastIndexOf(' ') + 1);
  return body.includes(link) ? body : `${body}\n${line}`;
};

/** שליחה לאיש קשר שאינו חבר (מטפל): מייל אם יש, אחרת SMS. מחזיר את הכתובת, או null אם אין לאן */
export async function sendToContact(
  to: { name: string; email: string | null; phone: string | null },
  templateKey: TemplateKey,
  vars: Record<string, string | number | null | undefined>,
  related?: { type: string; id: number },
) {
  const tpl = await prisma.messageTemplate.findUnique({ where: { key: templateKey } });
  if (!tpl || !tpl.active) return null;
  const channel = to.email ? 'EMAIL' : 'SMS';
  const address = to.email || to.phone || null;
  const all = { שם: to.name, ...vars };
  const row = await prisma.outboxMessage.create({
    data: {
      channel, toAddress: address, templateKey: tpl.key, subject: tpl.subject ? renderText(tpl.subject, all) : null, body: renderText(tpl.body, all),
      status: address ? 'QUEUED' : 'SKIPPED', error: address ? null : 'אין מייל או טלפון לשליחה', relatedType: related?.type, relatedId: related?.id,
    },
  });
  if (address) await deliver(row.id);
  return address;
}

/** ניסיון שליחה אחד להודעה בתור. הכישלון נשמר ולא נזרק */
export async function deliver(id: number) {
  const msg = await prisma.outboxMessage.findUnique({ where: { id } });
  if (!msg || (msg.status !== 'QUEUED' && msg.status !== 'FAILED')) return msg;
  const provider = getProvider();
  try {
    await provider.send({ channel: msg.channel as 'SMS' | 'EMAIL', to: msg.toAddress ?? '', subject: msg.subject, body: msg.body });
    return await prisma.outboxMessage.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, provider: provider.name, error: null },
    });
  } catch (e) {
    if (e instanceof NotSent) return prisma.outboxMessage.update({ where: { id }, data: { status: 'SKIPPED', provider: provider.name, error: e.message } });
    return prisma.outboxMessage.update({
      where: { id },
      data: { status: 'FAILED', attempts: { increment: 1 }, provider: provider.name, error: e instanceof Error ? e.message : 'שגיאת שליחה' },
    });
  }
}

/**
 * שליחת הודעה לחבר לפי התבנית וערוץ התקשורת המועדף שלו (ברירת מחדל SMS).
 * חבר בלי כתובת בערוץ הנבחר: ההודעה נרשמת כדולגה עם הסיבה, כדי שהצוות יראה שלא נשלחה.
 */
export async function sendToMember(input: SendInput) {
  const member = await prisma.member.findUnique({ where: { id: input.memberId } });
  if (!member) throw notFound('החבר');
  if (member.hiddenAt) return null; // הוסר
  const tpl = await prisma.messageTemplate.findUnique({ where: { key: input.templateKey } });
  if (!tpl || !tpl.active) return null; // תבנית כבויה: לא שולחים

  const vars = { שם: member.firstName, 'שם מלא': `${member.firstName} ${member.lastName}`, ...input.vars };
  const channel = input.channel ?? channelFor(member.preferredChannel, member.email);
  const to = channel === 'EMAIL' ? member.email : member.phone;
  const row = await prisma.outboxMessage.create({
    data: {
      memberId: member.id,
      channel,
      toAddress: to,
      templateKey: tpl.key,
      subject: tpl.subject ? renderText(tpl.subject, vars) : null,
      body: withLine(renderText(input.bodyOverride ?? tpl.body, vars), input.appendLine),
      status: to ? 'QUEUED' : 'SKIPPED',
      error: to ? null : channel === 'EMAIL' ? 'לחבר אין כתובת מייל' : 'לחבר אין מספר טלפון',
      relatedType: input.related?.type,
      relatedId: input.related?.id,
    },
  });
  return to ? deliver(row.id) : row;
}

/** ניסיון חוזר להודעות שנכשלו, עד MAX_ATTEMPTS */
export async function retryFailedMessages() {
  const failed = await prisma.outboxMessage.findMany({ where: { status: 'FAILED', attempts: { lt: MAX_ATTEMPTS } }, take: 50 });
  for (const m of failed) await deliver(m.id);
  return failed.length;
}

export async function listOutbox(query: { status?: string; memberId?: number; limit?: number }) {
  const all = await prisma.outboxMessage.findMany({
    where: { ...(query.status && { status: query.status }), ...(query.memberId && { memberId: query.memberId }) },
    orderBy: { id: 'desc' },
    take: 2000,
  });
  // הסינון לפי הרשאה קודם להגבלת הכמות
  const rows = all.filter(canSeeMessage).slice(0, Math.min(query.limit ?? 100, 500));
  const members = await prisma.member.findMany({
    where: { id: { in: rows.map((r) => r.memberId).filter((x): x is number => x != null) } },
    select: { id: true, firstName: true, lastName: true },
  });
  const name = new Map(members.map((m) => [m.id, `${m.firstName} ${m.lastName}`]));
  return rows.map((r) => ({
    id: r.id,
    memberId: r.memberId,
    memberName: r.memberId ? name.get(r.memberId) ?? null : null,
    channel: r.channel,
    toAddress: r.toAddress,
    templateKey: r.templateKey,
    subject: r.subject ? redactLinks(r.subject) : r.subject,
    body: redactLinks(r.body),
    status: r.status,
    error: r.error,
    attempts: r.attempts,
    createdAt: r.createdAt.toISOString(),
    sentAt: r.sentAt?.toISOString() ?? null,
  }));
}

export async function resendMessage(id: number) {
  const m = await prisma.outboxMessage.findUnique({ where: { id } });
  if (!m || !canSeeMessage(m)) throw notFound('ההודעה');
  if (m.status === 'SENT') throw new AppError(409, 'ALREADY_SENT', 'ההודעה כבר נשלחה');
  if (!m.toAddress) throw new AppError(409, 'NO_ADDRESS', 'אין כתובת לשליחה. יש להשלים את פרטי החבר');
  if (m.status === 'SKIPPED') throw new AppError(409, 'NOT_SENT', m.error ?? 'ההודעה לא נשלחה');
  const done = await deliver(id);
  return done && { id: done.id, status: done.status, error: done.error, attempts: done.attempts };
}

export async function listTemplates() {
  return prisma.messageTemplate.findMany({ orderBy: { id: 'asc' } });
}

export async function updateTemplate(id: number, data: { subject?: string | null; preview?: string | null; body?: string; active?: boolean }) {
  const t = await prisma.messageTemplate.findUnique({ where: { id } });
  if (!t) throw notFound('התבנית');
  return prisma.messageTemplate.update({
    where: { id },
    data: { ...(data.preview !== undefined && { preview: data.preview }), ...(data.subject !== undefined && { subject: data.subject }), ...(data.body !== undefined && { body: data.body }), ...(data.active !== undefined && { active: data.active }) },
  });
}
