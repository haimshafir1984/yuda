/**
 * ייבוא רשימת חברים קיימת מקובץ CSV (ייצוא מגיליון).
 * עקרונות: בדיקה מקדימה כברירת מחדל; לא מוחקים ולא דורסים חברים קיימים; ריצה חוזרת על אותו קובץ בטוחה;
 * תעודות זהות והטקסטים החופשיים (סיכומי פגישות, הערות) לא נקראים ולא נשמרים; הדוח כולל מספרים בלבד.
 */
import { prisma } from '../db';
import { AppError } from '../errors';
import { parseDateOnly, todayDateOnly } from '../lib/dates';
import { normalizePhone } from '../lib/phone';

// ---------- קריאת CSV ----------

/** מסיר BOM, מזהה מפריד (פסיק, נקודה-פסיק או טאב) לפי שורת הכותרת, ותומך בשדות במירכאות עם מפריד ושורה חדשה */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => { row.push(cell); cell = ''; rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) endRow();
  while (rows.length && rows[rows.length - 1].every((x) => x.trim() === '')) rows.pop();
  return rows;
}

// ---------- עמודות ----------

const ALIASES = {
  status: ['סטטוס', 'סטטוס כרטיס'],
  first: ['שם פרטי'],
  last: ['שם משפחה'],
  phone: ['טלפון', 'נייד', 'טלפון נייד'],
  email: ['מייל', 'אימייל', 'דוא"ל'],
  birth: ['תאריך לידה'],
  gender: ['מין', 'מגדר'],
  marital: ['סטטוס משפחתי'],
  children: ['ילדים', 'מספר ילדים'],
  joined: ['תאריך הצטרפות'],
  notes: ['הערות'],
} as const;
type Field = keyof typeof ALIASES;

const MISSING_LABEL: Partial<Record<Field, string>> = { first: 'שם פרטי', last: 'שם משפחה', phone: 'טלפון' };

const STATUS: Record<string, MemberStatus> = { 'חבר פעיל': 'ACTIVE', 'חבר לא פעיל': 'INACTIVE' };
export type MemberStatus = 'ACTIVE' | 'INACTIVE';
const STAFF_WORDS = ['עובד', 'עובדת'];
const MARITAL: Record<string, string> = {
  'רווק/ה': 'SINGLE', רווק: 'SINGLE', רווקה: 'SINGLE', 'נשוי/אה': 'MARRIED', נשוי: 'MARRIED', נשואה: 'MARRIED',
  'גרוש/ה': 'DIVORCED', גרוש: 'DIVORCED', גרושה: 'DIVORCED', 'אלמן/ה': 'WIDOWED', אלמן: 'WIDOWED', אלמנה: 'WIDOWED', 'פרוד/ה': 'SEPARATED', פרוד: 'SEPARATED', פרודה: 'SEPARATED',
};
const GENDER: Record<string, string> = { זכר: 'MALE', נקבה: 'FEMALE', גבר: 'MALE', אישה: 'FEMALE' };

/** טעויות כתיב נפוצות בכתובות מייל */
const TYPO_DOMAINS = new Set(['gmaik.com', 'gmial.com', 'gmai.com', 'gmal.com', 'gamil.com', 'hotmial.com', 'gmail.con', 'gmail.cim']);
const goodEmail = (v: string) => {
  const e = v.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 120) return null;
  const domain = e.split('@')[1];
  return TYPO_DOMAINS.has(domain) || /\.(con|cmo|ocm)$/.test(domain) ? null : e;
};

/** dd/mm/yyyy, d.m.yyyy או yyyy-mm-dd. מחזיר yyyy-mm-dd, או null אם התאריך לא קיים */
function parseDay(raw: string): string | null {
  const s = raw.trim();
  const m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s) ?? /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = s.includes('-') ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

const clean = (v: string | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

// ---------- תכנון ----------

export interface ImportOptions {
  apply: boolean;
  /** סטטוסים נוספים מהקובץ ("חבר מרחוק") והסטטוס שיקבלו במערכת */
  statusMap?: Record<string, MemberStatus>;
  includeStaff?: boolean;
  /** חבר מהקובץ שכבר קיים ב-CRM כ"הוסר": ברירת מחדל לא נוצר ולא חוזר. עם הדגל הכרטיס הקיים מוחזר (לא נוצר כרטיס כפול) */
  restoreRemoved?: boolean;
  today?: string;
}

interface NewMember {
  firstName: string; lastName: string; phone: string; phoneNormalized: string; email: string | null; birthYear: number | null;
  gender: string | null; maritalStatus: string | null; childrenCount: number | null; status: MemberStatus; joinDate: string;
}

export interface ImportReport {
  applied: boolean;
  rows: number;
  created: number;
  alreadyExist: number;
  /** נמצאו בקובץ והוסרו מהמערכת בעבר. לא נוצרים מחדש; מוחזרים רק עם restoreRemoved */
  removedInFile: number;
  restored: number;
  duplicatesInFile: number;
  skipped: { staff: number; minors: number; noName: number; noPhone: number; badPhone: number; unmappedStatus: Record<string, number> };
  fixed: { phoneZeroAdded: number; emailDropped: number; joinDateMissing: number; birthYearInvalid: number };
  warnings: { sharedPhone: number };
  /** מספרי רשומות (1 = שורת הכותרת) שנדלגו או שחלק משדותיהן נפסל. בלי שמות וטלפונים */
  problemRows: number[];
}

const MAX_ROWS = 5000;
const invalid = (message: string) => new AppError(400, 'IMPORT_INVALID', message);

const nameKey = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`.toLowerCase();

export async function importMembers(csv: string, opts: ImportOptions): Promise<ImportReport> {
  const table = parseCsv(csv);
  if (!table.length) throw invalid('הקובץ ריק');
  if (table.length > MAX_ROWS + 1) throw invalid(`בקובץ יותר מ-${MAX_ROWS} שורות. יש לפצל אותו`);
  const header = table[0].map(clean);
  const col = (f: Field) => header.findIndex((h) => (ALIASES[f] as readonly string[]).includes(h));
  const idx = Object.fromEntries((Object.keys(ALIASES) as Field[]).map((f) => [f, col(f)])) as Record<Field, number>;
  for (const f of ['first', 'last', 'phone'] as Field[]) if (idx[f] < 0) throw invalid(`בקובץ חסרה עמודה: ${MISSING_LABEL[f]}`);

  const today = opts.today ?? todayDateOnly();
  const thisYear = Number(today.slice(0, 4));
  const statusMap = { ...STATUS, ...(opts.statusMap ?? {}) };
  const report: ImportReport = {
    applied: opts.apply, rows: 0, created: 0, alreadyExist: 0, removedInFile: 0, restored: 0, duplicatesInFile: 0,
    skipped: { staff: 0, minors: 0, noName: 0, noPhone: 0, badPhone: 0, unmappedStatus: {} },
    fixed: { phoneZeroAdded: 0, emailDropped: 0, joinDateMissing: 0, birthYearInvalid: 0 },
    warnings: { sharedPhone: 0 }, problemRows: [],
  };
  const problem = new Set<number>();
  const planned = new Map<string, NewMember>();

  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    if (cells.every((c) => c.trim() === '')) continue;
    report.rows++;
    const get = (f: Field) => (idx[f] >= 0 ? clean(cells[idx[f]]) : '');
    const skip = (why: () => void) => { why(); problem.add(r + 1); };

    const notes = get('notes');
    const statusRaw = get('status');
    if (!opts.includeStaff && (STAFF_WORDS.includes(notes) || STAFF_WORDS.includes(statusRaw))) { skip(() => report.skipped.staff++); continue; }

    let status: MemberStatus | undefined;
    if (idx.status >= 0) {
      status = statusMap[statusRaw];
      if (!status) { skip(() => { const k = statusRaw || '(ריק)'; report.skipped.unmappedStatus[k] = (report.skipped.unmappedStatus[k] ?? 0) + 1; }); continue; }
    } else status = statusMap[notes] ?? 'ACTIVE'; // קובץ בלי עמודת סטטוס: הסטטוס יכול להופיע ב"הערות", ואחרת פעיל

    const firstName = get('first');
    const lastName = get('last');
    if (!firstName || !lastName) { skip(() => report.skipped.noName++); continue; }

    const rawPhone = get('phone');
    const digits = rawPhone.replace(/\D/g, '');
    if (!digits) { skip(() => report.skipped.noPhone++); continue; }
    const phone = normalizePhone(rawPhone);
    if (phone.length < 9 || phone.length > 12) { skip(() => report.skipped.badPhone++); continue; }
    const zeroAdded = !digits.startsWith('0') && !digits.startsWith('972') && phone.startsWith('0');

    const birthRaw = get('birth');
    const birthDay = birthRaw ? parseDay(birthRaw) : null;
    let birthYear: number | null = birthDay ? Number(birthDay.slice(0, 4)) : null;
    let birthBad = !!birthRaw && !birthDay;
    if (birthYear !== null && (birthYear < 1900 || birthYear > thisYear)) { birthYear = null; birthBad = true; }
    if (birthDay && birthYear !== null) {
      const age = thisYear - birthYear - (today.slice(5) < birthDay.slice(5) ? 1 : 0);
      if (age < 18) { skip(() => report.skipped.minors++); continue; }
    }

    // מכאן החבר נכנס. תיקונים בשדות נספרים בנפרד
    if (zeroAdded) report.fixed.phoneZeroAdded++;
    if (birthBad) { report.fixed.birthYearInvalid++; problem.add(r + 1); }
    const emailRaw = get('email');
    const email = emailRaw ? goodEmail(emailRaw) : null;
    if (emailRaw && !email) { report.fixed.emailDropped++; problem.add(r + 1); }
    const joinRaw = get('joined');
    const joinDate = (joinRaw && parseDay(joinRaw)) || null;
    if (!joinDate) report.fixed.joinDateMissing++;
    const childrenRaw = get('children');
    const children = /^\d+$/.test(childrenRaw) ? Math.min(Number(childrenRaw), 30) : ['לא', 'אין'].includes(childrenRaw) ? 0 : null;

    const member: NewMember = {
      firstName, lastName, phone, phoneNormalized: phone, email, birthYear,
      gender: GENDER[get('gender')] ?? null, maritalStatus: MARITAL[get('marital')] ?? null, childrenCount: children, status, joinDate: joinDate ?? today,
    };
    const key = `${phone}|${nameKey(member)}`;
    const first = planned.get(key);
    if (!first) { planned.set(key, member); continue; }
    // אותו אדם פעמיים בקובץ: משלימים את מה שחסר בשורה הראשונה
    report.duplicatesInFile++;
    first.email ??= member.email; first.birthYear ??= member.birthYear; first.gender ??= member.gender;
    first.maritalStatus ??= member.maritalStatus; first.childrenCount ??= member.childrenCount;
  }

  // חברים שכבר קיימים (אותו טלפון ואותו שם) לא מיובאים שוב
  // (שליפה רגילה מסננת חברים שהוסרו, ולכן שואלים עליהם בנפרד: אחרת ייבוא חוזר היה יוצר אותם מחדש)
  const sel = { id: true, phoneNormalized: true, firstName: true, lastName: true } as const;
  const existing = await prisma.member.findMany({ select: sel });
  const removed = await prisma.member.findMany({ where: { hiddenAt: { not: null } }, select: sel });
  const existingKeys = new Set(existing.map((m) => `${m.phoneNormalized}|${nameKey(m)}`));
  const removedByKey = new Map(removed.map((m) => [`${m.phoneNormalized}|${nameKey(m)}`, m.id]));
  const toCreate = [...planned.entries()].filter(([k]) => !existingKeys.has(k) && !removedByKey.has(k)).map(([, m]) => m);
  const removedIds = [...planned.keys()].filter((k) => !existingKeys.has(k) && removedByKey.has(k)).map((k) => removedByKey.get(k)!);
  report.removedInFile = removedIds.length;
  report.restored = opts.restoreRemoved ? removedIds.length : 0;
  report.alreadyExist = planned.size - toCreate.length - removedIds.length;
  report.created = toCreate.length;

  // טלפון משותף לכמה אנשים: הם ייחסמו ברישום באתר, כי הזיהוי הוא לפי טלפון
  const people = new Map<string, Set<string>>();
  const add = (phone: string, name: string) => people.set(phone, (people.get(phone) ?? new Set()).add(name));
  existing.forEach((m) => add(m.phoneNormalized, nameKey(m)));
  toCreate.forEach((m) => add(m.phoneNormalized, nameKey(m)));
  report.warnings.sharedPhone = [...people.values()].filter((s) => s.size > 1).reduce((n, s) => n + s.size, 0);
  report.problemRows = [...problem].sort((a, b) => a - b);

  if (opts.apply && opts.restoreRemoved && removedIds.length) {
    await prisma.member.updateMany({ where: { id: { in: removedIds }, hiddenAt: { not: null } }, data: { hiddenAt: null } });
  }
  if (opts.apply && toCreate.length) {
    for (let i = 0; i < toCreate.length; i += 400) {
      await prisma.member.createMany({
        data: toCreate.slice(i, i + 400).map((m) => ({
          firstName: m.firstName, lastName: m.lastName, phone: m.phone, phoneNormalized: m.phoneNormalized, email: m.email, birthYear: m.birthYear,
          gender: m.gender, maritalStatus: m.maritalStatus, childrenCount: m.childrenCount, status: m.status, preferredChannel: 'SMS',
          joinDate: parseDateOnly(m.joinDate),
        })),
      });
    }
  }
  return report;
}
