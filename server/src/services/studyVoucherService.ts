/**
 * שוברי צא ולמד: קטלוג, המרת נקודות, מימוש, והתחשבנות מול בתי עסק.
 * החבר בוחר ומממש בדף האישי. הצוות מנהל את הקטלוג ומטפל בהטבות ידניות.
 */
import type { StudyVoucher, StudyVoucherIssue } from '@prisma/client';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { todayDateOnly } from '../lib/dates';
import { sendToMember } from '../messaging/messageService';
import { readFile, saveFile } from '../files/fileStore';
import { systemSubcategory } from './financeDefaults';
import { balances } from './studyPointsService';

export const voucherTypes = { LOCAL: 'שובר בית עסק', PURCHASED: 'שובר קנוי', MANUAL: 'הטבה בטיפול ידני' } as const;
const fail = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך לא תקין');
const count = z.number().int().min(0).max(100_000).nullish().transform((v) => v ?? null);

export const voucherSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם').max(150),
  type: z.enum(['LOCAL', 'PURCHASED', 'MANUAL']),
  points: z.number({ required_error: 'יש להזין עלות בנקודות' }).int().min(1, 'יש להזין עלות בנקודות').max(100_000),
  vendorId: z.number().int().positive().nullish().transform((v) => v ?? null),
  cashValue: z.number().min(0).max(100_000).nullish().transform((v) => v ?? null),
  details: opt(1000),
  infoUrl: opt(500).refine((v) => !v || /^https?:\/\//.test(v), 'כתובת שמתחילה ב-http'),
  validUntil: day.nullish().transform((v) => v ?? null),
  initialStock: count,
  maxPerMember: count,
  stopped: z.boolean().optional(),
});
export const codesSchema = z.object({ codes: z.string().trim().min(1, 'יש להדביק קודים או קישורים, אחד בשורה').max(100_000) });
export const handleSchema = z.object({ note: opt(1000) });
export const settlementQuerySchema = z.object({ vendorId: z.coerce.number().int().positive().optional(), from: day.optional(), to: day.optional(), paid: z.enum(['yes', 'no']).optional() });
export const paymentSchema = z.object({
  issueIds: z.array(z.number().int().positive()).min(1, 'יש לסמן שוברים'),
  amount: z.number().positive('יש להזין את הסכום ששולם').max(10_000_000),
  paidDate: day,
  method: z.enum(['TRANSFER', 'CHECK', 'CASH'], { errorMap: () => ({ message: 'יש לבחור אופן תשלום' }) }),
});

type WithCounts = StudyVoucher & { codes: { issueId: number | null }[]; issues: { status: string }[] };
const withCounts = { codes: { select: { issueId: true } }, issues: { select: { status: true } } } as const;

/** המלאי הנותר. בקנוי: קודים פנויים. null: בלי הגבלה */
function stockOf(v: WithCounts) {
  if (v.type === 'PURCHASED') return v.codes.filter((c) => c.issueId === null).length;
  return v.initialStock === null ? null : Math.max(0, v.initialStock - v.issues.filter((i) => i.status !== 'CANCELLED').length);
}
function statusOf(v: WithCounts) {
  if (v.stopped) return 'STOPPED';
  if (v.validUntil && v.validUntil < todayDateOnly()) return 'EXPIRED';
  return stockOf(v) === 0 ? 'SOLD_OUT' : 'ACTIVE';
}

const vendorNames = async () => new Map((await prisma.vendor.findMany({ select: { id: true, name: true } })).map((v) => [v.id, v.name]));
const memberNames = async (ids: number[]) =>
  new Map((await prisma.member.findMany({ where: { id: { in: ids }, hiddenAt: undefined }, select: { id: true, firstName: true, lastName: true, phone: true } })).map((m) => [m.id, m]));

/** סטטוס השובר אצל החבר. "פג תוקף" נגזר מהתוקף ולא נשמר */
function issueStatus(i: StudyVoucherIssue, v: { type: string; validUntil: string | null }) {
  if (i.status === 'PENDING' && v.type !== 'MANUAL' && v.validUntil && v.validUntil < todayDateOnly()) return 'EXPIRED';
  if (i.status === 'PENDING' && v.type === 'PURCHASED') return 'DELIVERED';
  return i.status;
}

export async function catalog() {
  const [rows, vendors, issues] = await Promise.all([
    prisma.studyVoucher.findMany({ include: { ...withCounts, codes: { select: { id: true, code: true, issueId: true, issue: { select: { memberId: true, date: true } } }, orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
    vendorNames(),
    prisma.studyVoucherIssue.findMany({ include: { voucher: true, code: true }, orderBy: { id: 'desc' }, take: 300 }),
  ]);
  const members = await memberNames([...issues.map((i) => i.memberId), ...rows.flatMap((r) => r.codes.flatMap((c) => (c.issue ? [c.issue.memberId] : [])))]);
  return {
    vouchers: rows.map(({ codes, issues: used, imageFileId, ...v }) => ({
      ...v, image: imageFileId ? `/study/vouchers/${v.id}/image?v=${imageFileId}` : null,
      codesList: codes.map((c) => {
        const m = c.issue ? members.get(c.issue.memberId) : null;
        return { id: c.id, code: c.code, used: c.issueId !== null, boughtBy: m ? `${m.firstName} ${m.lastName}` : null, boughtAt: c.issue?.date ?? null };
      }),
      vendorName: v.vendorId ? vendors.get(v.vendorId) ?? null : null,
      stock: stockOf({ ...v, imageFileId, codes, issues: used }), status: statusOf({ ...v, imageFileId, codes, issues: used }),
      issued: used.filter((i) => i.status !== 'CANCELLED').length, codesTotal: codes.length,
    })),
    issues: issues.map((i) => {
      const m = members.get(i.memberId);
      return {
        id: i.id, memberId: i.memberId, memberName: m ? `${m.firstName} ${m.lastName}` : '', phone: m?.phone ?? '', voucher: i.voucher.name, type: i.voucher.type,
        points: i.points, date: i.date, status: issueStatus(i, i.voucher), redeemedAt: i.redeemedAt?.toISOString() ?? null, handlingNote: i.handlingNote,
      };
    }),
    vendors: [...vendors].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'he')),
  };
}

async function checkVoucher(input: z.infer<typeof voucherSchema>) {
  if (input.type === 'LOCAL') {
    if (!input.vendorId || !(await prisma.vendor.findUnique({ where: { id: input.vendorId } }))) throw fail('vendorId', 'יש לבחור בית עסק מרשימת הספקים');
    if (input.cashValue === null) throw fail('cashValue', 'יש להזין את הסכום שמשלמים לבית העסק');
  }
  if (input.type !== 'PURCHASED' && input.initialStock === null) throw fail('initialStock', 'יש להזין מלאי התחלתי');
}

export async function createVoucher(input: z.infer<typeof voucherSchema>) {
  await checkVoucher(input);
  await prisma.studyVoucher.create({ data: input });
  return catalog();
}

export async function updateVoucher(id: number, input: z.infer<typeof voucherSchema>) {
  const v = await prisma.studyVoucher.findUnique({ where: { id }, include: { _count: { select: { issues: true, codes: true } } } });
  if (!v) throw notFound('השובר');
  if (input.type !== v.type && (v._count.issues || v._count.codes)) throw fail('type', 'אי אפשר להחליף סוג לשובר שכבר יש בו קודים או המרות');
  await checkVoucher(input);
  await prisma.studyVoucher.update({ where: { id }, data: input });
  return catalog();
}

const isImage = (data: unknown) => Buffer.isBuffer(data) && (data[0] === 0xff || data[0] === 0x89);

export async function setVoucherImage(id: number, data: unknown, name: string) {
  if (!(await prisma.studyVoucher.findUnique({ where: { id } }))) throw notFound('השובר');
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.studyVoucher.update({ where: { id }, data: { imageFileId: file.id } });
  return catalog();
}

export async function removeVoucherImage(id: number) {
  if (!(await prisma.studyVoucher.findUnique({ where: { id } }))) throw notFound('השובר');
  await prisma.studyVoucher.update({ where: { id }, data: { imageFileId: null } });
  return catalog();
}

export async function readVoucherImage(id: number) {
  const v = await prisma.studyVoucher.findUnique({ where: { id } });
  if (!v?.imageFileId) throw notFound('התמונה');
  return readFile(v.imageFileId);
}

export async function addCodes(voucherId: number, text: string) {
  const v = await prisma.studyVoucher.findUnique({ where: { id: voucherId }, include: { codes: { select: { code: true } } } });
  if (!v) throw notFound('השובר');
  if (v.type !== 'PURCHASED') throw new AppError(409, 'NOT_PURCHASED', 'קודים מוסיפים רק לשובר קנוי');
  const known = new Set(v.codes.map((c) => c.code));
  const fresh = [...new Set(text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))].filter((c) => !known.has(c));
  if (fresh.length) await prisma.studyVoucherCode.createMany({ data: fresh.map((code) => ({ voucherId, code })) });
  return catalog();
}

/* ---------- החבר ---------- */

const maskEmail = (email: string) => email.replace(/^(.)[^@]*/, '$1***');

/** מה שהחבר רואה בטאב "צא ולמד" בדף האישי. null: לא חבר מועדון */
export async function memberArea(memberId: number) {
  const club = await prisma.studyClubMember.findUnique({ where: { memberId } });
  if (!club) return null;
  const [rows, issues, series, vendors, member, points] = await Promise.all([
    prisma.studyVoucher.findMany({ include: withCounts, orderBy: { id: 'asc' } }),
    prisma.studyVoucherIssue.findMany({ where: { memberId, status: { not: 'CANCELLED' } }, include: { voucher: true }, orderBy: { id: 'desc' } }),
    prisma.studySeriesRegistration.findMany({ where: { memberId, status: { in: ['APPROVED', 'LEFT'] } }, include: { series: true }, orderBy: { id: 'desc' } }),
    vendorNames(),
    prisma.member.findUniqueOrThrow({ where: { id: memberId } }),
    balances([memberId]),
  ]);
  const balance = points.get(memberId) ?? 0;
  const mine = (voucherId: number) => issues.filter((i) => i.voucherId === voucherId).length;
  return {
    balance,
    series: series.map((r) => ({ id: r.id, name: r.series.name, year: r.series.year })),
    catalog: club.status !== 'ACTIVE' ? [] : rows.filter((v) => statusOf(v) === 'ACTIVE').map((v) => ({
      id: v.id, name: v.name, type: v.type, points: v.points, image: v.imageFileId ? `/api/public/study/voucher-image/${v.id}?v=${v.imageFileId}` : null, vendorName: v.vendorId ? vendors.get(v.vendorId) ?? null : null,
      details: v.type === 'PURCHASED' ? null : v.details, infoUrl: v.infoUrl,
      blocked: balance < v.points ? 'אין מספיק נקודות' : v.maxPerMember !== null && mine(v.id) >= v.maxPerMember ? 'הגעת לכמות המקסימלית לשובר הזה'
        : v.type === 'PURCHASED' && !member.email ? 'השובר נשלח במייל. יש לעדכן כתובת מייל למטה' : null,
    })),
    vouchers: issues.map((i) => ({
      id: i.id, name: i.voucher.name, type: i.voucher.type, image: i.voucher.imageFileId ? `/api/public/study/voucher-image/${i.voucherId}?v=${i.voucher.imageFileId}` : null, vendorName: i.voucher.vendorId ? vendors.get(i.voucher.vendorId) ?? null : null,
      details: i.voucher.type === 'PURCHASED' ? null : i.voucher.details, date: i.date, validUntil: i.voucher.validUntil, maxPerMember: i.voucher.maxPerMember,
      status: issueStatus(i, i.voucher), redeemedAt: i.redeemedAt?.toISOString() ?? null,
      sentTo: i.voucher.type === 'PURCHASED' && member.email ? maskEmail(member.email) : null,
    })),
  };
}

// המרות אחת אחרי השנייה: שתי לחיצות במקביל לא ינצלו את אותן נקודות או את אותו קוד
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
};

async function sendCode(issueId: number) {
  const i = await prisma.studyVoucherIssue.findUniqueOrThrow({ where: { id: issueId }, include: { voucher: true, code: true } });
  await sendToMember({
    memberId: i.memberId, templateKey: 'study.voucher.code', channel: 'EMAIL', related: { type: 'STUDY', id: i.id },
    vars: { שובר: i.voucher.name, קוד: i.code?.code ?? '', תוקף: i.voucher.validUntil ? `בתוקף עד ${i.voucher.validUntil.split('-').reverse().join('/')}.` : '' },
  });
  await prisma.studyVoucherIssue.update({ where: { id: issueId }, data: { lastSentAt: new Date() } });
}

export function choose(memberId: number, voucherId: number) {
  return serial(async () => {
    const area = await memberArea(memberId);
    const item = area?.catalog.find((v) => v.id === voucherId);
    if (!item) throw new AppError(409, 'NOT_AVAILABLE', 'השובר לא זמין');
    if (item.blocked) throw new AppError(409, 'BLOCKED', item.blocked);
    const v = await prisma.studyVoucher.findUniqueOrThrow({ where: { id: voucherId } });
    const issue = await prisma.$transaction(async (tx) => {
      const created = await tx.studyVoucherIssue.create({ data: { voucherId, memberId, points: v.points, cashValue: v.cashValue, date: todayDateOnly() } });
      if (v.type === 'PURCHASED') {
        const code = await tx.studyVoucherCode.findFirst({ where: { voucherId, issueId: null }, orderBy: { id: 'asc' } });
        if (!code) throw new AppError(409, 'NOT_AVAILABLE', 'השובר אזל');
        await tx.studyVoucherCode.update({ where: { id: code.id }, data: { issueId: created.id } });
      }
      return created;
    });
    if (v.type === 'PURCHASED') await sendCode(issue.id);
    if (v.type === 'MANUAL') await sendToMember({ memberId, templateKey: 'study.voucher.manual', vars: { שובר: v.name }, related: { type: 'STUDY', id: issue.id } });
    return issue.id;
  });
}

async function ownIssue(memberId: number, issueId: number) {
  const i = await prisma.studyVoucherIssue.findFirst({ where: { id: issueId, memberId, status: { not: 'CANCELLED' } }, include: { voucher: true } });
  if (!i) throw notFound('השובר');
  return i;
}

/** לחיצה בקופה בנוכחות הקופאי: לצמיתות */
export async function redeem(memberId: number, issueId: number) {
  const i = await ownIssue(memberId, issueId);
  if (i.voucher.type !== 'LOCAL') throw new AppError(409, 'NOT_LOCAL', 'השובר הזה לא ממומש בקופה');
  if (issueStatus(i, i.voucher) === 'EXPIRED') throw new AppError(409, 'EXPIRED', 'תוקף השובר פג');
  const done = await prisma.studyVoucherIssue.updateMany({ where: { id: issueId, status: 'PENDING' }, data: { status: 'REDEEMED', redeemedAt: new Date() } });
  if (!done.count) throw new AppError(409, 'REDEEMED', 'השובר כבר מומש');
}

export async function resend(memberId: number, issueId: number) {
  const i = await ownIssue(memberId, issueId);
  if (i.voucher.type !== 'PURCHASED') throw new AppError(409, 'NOT_PURCHASED', 'אין קוד לשליחה');
  if (i.lastSentAt && Date.now() - i.lastSentAt.getTime() < 60_000) throw new AppError(429, 'TOO_SOON', 'השובר נשלח לפני רגע. אפשר לשלוח שוב בעוד דקה');
  await sendCode(issueId);
}

/* ---------- הצוות ---------- */

async function manualIssue(id: number) {
  const i = await prisma.studyVoucherIssue.findUnique({ where: { id }, include: { voucher: true } });
  if (!i) throw notFound('ההטבה');
  if (i.voucher.type !== 'MANUAL') throw new AppError(409, 'NOT_MANUAL', 'הפעולה הזאת רק להטבה בטיפול ידני');
  if (i.status !== 'PENDING') throw new AppError(409, 'DECIDED', 'ההטבה כבר טופלה או בוטלה');
}

export async function markHandled(id: number, note: string | null) {
  await manualIssue(id);
  await prisma.studyVoucherIssue.update({ where: { id }, data: { status: 'REDEEMED', redeemedAt: new Date(), handlingNote: note } });
  return catalog();
}

/** ביטול חריג: הנקודות חוזרות ליתרה והמלאי חוזר */
export async function cancelIssue(id: number, note: string | null) {
  await manualIssue(id);
  await prisma.studyVoucherIssue.update({ where: { id }, data: { status: 'CANCELLED', handlingNote: note } });
  return catalog();
}

/* ---------- התחשבנות ---------- */

export async function settlement(q: z.infer<typeof settlementQuerySchema>) {
  const [issues, payments, vendors] = await Promise.all([
    prisma.studyVoucherIssue.findMany({
      where: { status: 'REDEEMED', voucher: { type: 'LOCAL', vendorId: q.vendorId }, ...(q.paid ? { paymentId: q.paid === 'yes' ? { not: null } : null } : {}) },
      include: { voucher: true },
      orderBy: { redeemedAt: 'asc' },
    }),
    prisma.studyVoucherPayment.findMany({ where: { vendorId: q.vendorId }, orderBy: { id: 'desc' } }),
    vendorNames(),
  ]);
  const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const rows = issues
    .map((i) => ({ id: i.id, vendorId: i.voucher.vendorId!, vendorName: vendors.get(i.voucher.vendorId!) ?? '', voucher: i.voucher.name, memberId: i.memberId, redeemed: localDay(i.redeemedAt!), amount: i.cashValue ?? 0, paid: i.paymentId !== null }))
    .filter((r) => (!q.from || r.redeemed >= q.from) && (!q.to || r.redeemed <= q.to));
  const members = await memberNames(rows.map((r) => r.memberId));
  return {
    rows: rows.map((r) => ({ ...r, memberName: members.has(r.memberId) ? `${members.get(r.memberId)!.firstName} ${members.get(r.memberId)!.lastName}` : '' })),
    total: rows.length,
    amount: Math.round(rows.reduce((n, r) => n + r.amount, 0) * 100) / 100,
    payments: payments.map((p) => ({ ...p, vendorName: vendors.get(p.vendorId) ?? '' })),
    vendors: [...new Set((await prisma.studyVoucher.findMany({ where: { type: 'LOCAL' } })).map((v) => v.vendorId!))].map((id) => ({ id, name: vendors.get(id) ?? '' })),
  };
}

/** "סגור התחשבנות וסמן כשולם": שורת תשלום אחת לבית עסק, ושורת הוצאה מקושרת. שובר לא משולם פעמיים */
export async function closeSettlement(input: z.infer<typeof paymentSchema>) {
  const ids = [...new Set(input.issueIds)];
  const issues = await prisma.studyVoucherIssue.findMany({ where: { id: { in: ids }, status: 'REDEEMED', paymentId: null, voucher: { type: 'LOCAL' } }, include: { voucher: true } });
  if (issues.length !== ids.length) throw new AppError(409, 'ALREADY_PAID', 'חלק מהשוברים כבר שולמו או שלא מומשו. רעננו את הרשימה');
  const vendorIds = [...new Set(issues.map((i) => i.voucher.vendorId!))];
  if (vendorIds.length !== 1) throw fail('issueIds', 'התחשבנות נסגרת לבית עסק אחד בכל פעם');
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorIds[0] } });
  const dates = issues.map((i) => todayOf(i.redeemedAt!)).sort();
  await prisma.$transaction(async (tx) => {
    const sub = await systemSubcategory('STUDY_VOUCHERS', tx);
    const expense = await tx.expense.create({
      data: {
        month: input.paidDate.slice(0, 7), dueDate: input.paidDate, paidDate: input.paidDate, amount: input.amount, subcategoryId: sub.id,
        description: `שוברי צא ולמד: ${issues.length} מימושים`, payeeType: 'VENDOR', vendorId: vendor.id, payeeName: vendor.name, method: input.method, createdByName: currentActorName(),
      },
    });
    const payment = await tx.studyVoucherPayment.create({
      data: { vendorId: vendor.id, fromDate: dates[0], toDate: dates.at(-1)!, count: issues.length, amount: input.amount, paidDate: input.paidDate, method: input.method, expenseId: expense.id, createdBy: currentActorName() },
    });
    const done = await tx.studyVoucherIssue.updateMany({ where: { id: { in: ids }, paymentId: null }, data: { paymentId: payment.id } });
    if (done.count !== ids.length) throw new AppError(409, 'ALREADY_PAID', 'חלק מהשוברים כבר שולמו');
  });
  return settlement({});
}

const todayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const pendingBenefitsCount = () => prisma.studyVoucherIssue.count({ where: { status: 'PENDING', voucher: { type: 'MANUAL' } } });
