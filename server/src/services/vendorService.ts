/**
 * ספקים (גל 5, שלב א'): כרטיס ספק, תחומים, דגלים, אנשי קשר, ספק מסוג מטפל וספק מרובה מטפלים (כמו סמט).
 * כל מטפל שייך לכרטיס ספק. הכרטסת (שורות ההוצאה) תתמלא כשייבנה אזור ההוצאות.
 *
 * הרשאות: ניהול (מנהל כללי, מנהלת כספים) רואה ועושה הכל. עריכה (עו"סיות) רואות רק ספקי טיפול,
 * יכולות לפתוח כרטיס מטפל ומטפל בתוך ספק מרובה מטפלים, אבל לא ספק מרובה מטפלים חדש. דגלים שייכים לניהול.
 * רשימת המטופלים מגלה מי בטיפול, ולכן מוצגת רק למי שמורשה לראות שפ"ח.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currentActorName, currentUser } from '../auth/context';
import { LEVEL, MATRIX } from '../auth/permissions';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { fileDto, readFile, saveFile } from '../files/fileStore';
import { sendToContact } from '../messaging/messageService';

export const VENDOR_KINDS = { REGULAR: 'ספק', THERAPIST: 'מטפל', MULTI_THERAPIST: 'ספק מרובה מטפלים' } as const;
export const THERAPY_DOMAIN = 'טיפול';
export const VENDOR_FILE_CATEGORIES = ['VENDOR_CONTRACT', 'THERAPIST_CV', 'THERAPIST_CERTIFICATE'] as const;
type FileCategory = (typeof VENDOR_FILE_CATEGORIES)[number];
const THERAPY_KINDS = ['THERAPIST', 'MULTI_THERAPIST'];

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const email = opt(200).refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'כתובת מייל לא תקינה');
const price = z.coerce.number({ invalid_type_error: 'יש להזין מחיר לפגישה' }).min(0, 'מחיר לא יכול להיות שלילי').max(100000);

const contactSchema = z.object({ name: z.string().trim().min(1, 'יש להזין שם').max(100), role: opt(100), phone: opt(30), email });

export const vendorSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם').max(200),
  kind: z.enum(['REGULAR', 'THERAPIST', 'MULTI_THERAPIST'], { errorMap: () => ({ message: 'יש לבחור סוג ספק' }) }),
  domainId: z.number().int().positive().nullish(),
  description: opt(4000),
  redFlag: z.boolean().optional(),
  blackFlag: z.boolean().optional(),
  contacts: z.array(contactSchema).max(20).default([]),
  /** פרטי המטפל, בספק מסוג מטפל */
  therapist: z.object({ phone: opt(30), email, pricePerSession: price, active: z.boolean().default(true) }).nullish(),
  /** חוזה חתום שהועלה מראש. חובה בפתיחת כרטיס של מטפל ושל ספק מרובה מטפלים */
  contractFileId: z.number().int().positive().nullish(),
});
export type VendorInput = z.infer<typeof vendorSchema>;

export const multiTherapistSchema = z.object({
  fullName: z.string().trim().min(1, 'יש להזין שם').max(100), phone: opt(30), email, pricePerSession: price, active: z.boolean().default(true),
});

export const domainSchema = z.object({ name: z.string().trim().min(1, 'יש להזין שם תחום').max(100), active: z.boolean().default(true) });

const fieldError = (field: string, message: string) => new AppError(400, 'VALIDATION', message, { fields: { [field]: message } });
const forbidden = (message: string) => new AppError(403, 'FORBIDDEN', message);

/** בלי משתמש (סידינג ופעולות מערכת) הגישה מלאה */
function access() {
  const u = currentUser();
  return {
    full: !u || MATRIX[u.role].vendors >= LEVEL.MANAGE,
    patients: !u || MATRIX[u.role].treatments >= LEVEL.VIEW,
  };
}

const include = {
  domain: true,
  contacts: { orderBy: { id: 'asc' } },
  therapists: { orderBy: [{ active: 'desc' }, { fullName: 'asc' }] },
  files: { orderBy: { id: 'asc' } },
} satisfies Prisma.VendorInclude;
type VendorFull = Prisma.VendorGetPayload<{ include: typeof include }>;

/** ספק שאינו ספק טיפול לא קיים מבחינת מי שרואה רק ספקי טיפול */
async function load(id: number): Promise<VendorFull> {
  const v = await prisma.vendor.findUnique({ where: { id }, include });
  if (!v || (!access().full && !THERAPY_KINDS.includes(v.kind))) throw notFound('הספק');
  return v;
}

const hasContract = (v: { kind: string; files: { category: string }[] }) => v.files.some((f) => f.category === 'VENDOR_CONTRACT');

const summary = (v: VendorFull) => ({
  id: v.id,
  name: v.name,
  kind: v.kind,
  domainId: v.domainId,
  domainName: THERAPY_KINDS.includes(v.kind) ? THERAPY_DOMAIN : v.domain?.name ?? null,
  description: v.description,
  ...(access().full ? { redFlag: v.redFlag, blackFlag: v.blackFlag } : {}),
  missingContract: THERAPY_KINDS.includes(v.kind) && !hasContract(v),
  therapistCount: v.therapists.length,
});

/** מטופלים של מטפל: מי שמטופל אצלו עכשיו, ומי שטופל אצלו בעבר */
async function patientsOf(therapistIds: number[]) {
  if (!therapistIds.length) return new Map<number, { treatmentId: number; memberId: number; memberName: string; status: string; current: boolean }[]>();
  const [rows, history] = await Promise.all([
    prisma.psychologicalTreatment.findMany({ where: { currentTherapistId: { in: therapistIds } }, include: { member: true } }),
    prisma.treatmentTherapistHistory.findMany({ where: { therapistId: { in: therapistIds } }, include: { treatment: { include: { member: true } } } }),
  ]);
  const map = new Map<number, Map<number, { treatmentId: number; memberId: number; memberName: string; status: string; current: boolean }>>();
  const add = (therapistId: number, t: { id: number; memberId: number; status: string; member: { firstName: string; lastName: string } }, current: boolean) => {
    const list = map.get(therapistId) ?? new Map();
    if (!list.get(t.id)?.current) list.set(t.id, { treatmentId: t.id, memberId: t.memberId, memberName: `${t.member.firstName} ${t.member.lastName}`, status: t.status, current });
    map.set(therapistId, list);
  };
  for (const t of rows) add(t.currentTherapistId!, t, true);
  for (const h of history) add(h.therapistId, h.treatment, false);
  return new Map([...map].map(([k, v]) => [k, [...v.values()].sort((a, b) => Number(b.current) - Number(a.current) || a.memberName.localeCompare(b.memberName, 'he'))]));
}

async function detail(v: VendorFull) {
  const showPatients = access().patients && THERAPY_KINDS.includes(v.kind);
  const patients = showPatients ? await patientsOf(v.therapists.map((t) => t.id)) : null;
  return {
    ...summary(v),
    guidelinesSentAt: v.guidelinesSentAt?.toISOString() ?? null,
    createdByName: v.createdByName,
    createdAt: v.createdAt.toISOString(),
    contacts: v.contacts.map(({ id, name, role, phone, email: mail }) => ({ id, name, role, phone, email: mail })),
    files: v.files.filter((f) => f.therapistId === null).map(fileDto),
    therapists: v.therapists.map((t) => ({
      id: t.id, fullName: t.fullName, phone: t.phone, email: t.email, pricePerSession: t.pricePerSession, active: t.active,
      files: v.files.filter((f) => f.therapistId === t.id).map(fileDto),
      patients: patients ? patients.get(t.id) ?? [] : null,
    })),
  };
}

export async function getVendor(id: number) {
  return detail(await load(id));
}

export async function listVendors(f: { q?: string; kind?: string; domainId?: number; flag?: string }) {
  const { full } = access();
  const rows = await prisma.vendor.findMany({
    where: {
      AND: [
        full ? {} : { kind: { in: THERAPY_KINDS } },
        f.kind ? { kind: f.kind } : {},
        f.domainId ? { domainId: f.domainId } : {},
        full && f.flag === 'red' ? { redFlag: true } : {},
        full && f.flag === 'black' ? { blackFlag: true } : {},
      ],
    },
    include,
  });
  const q = f.q?.trim();
  const found = q ? rows.filter((v) => [v.name, v.description, ...v.contacts.map((c) => c.name), ...v.therapists.map((t) => t.fullName)].some((x) => x?.includes(q))) : rows;
  return found.sort((a, b) => a.name.localeCompare(b.name, 'he')).map(summary);
}

export async function vendorMeta() {
  const domains = await prisma.vendorDomain.findMany({ orderBy: { name: 'asc' } });
  const { full } = access();
  return {
    kinds: VENDOR_KINDS,
    therapyDomain: THERAPY_DOMAIN,
    domains: domains.map((d) => ({ id: d.id, name: d.name, active: d.active })),
    /** אילו סוגי ספקים המשתמש רשאי לפתוח */
    creatableKinds: full ? Object.keys(VENDOR_KINDS) : ['THERAPIST'],
    fullAccess: full,
  };
}

async function domainFor(kind: string, domainId: number | null | undefined, current?: number | null) {
  if (THERAPY_KINDS.includes(kind) || !domainId) return null;
  const d = await prisma.vendorDomain.findUnique({ where: { id: domainId } });
  if (!d || (!d.active && d.id !== current)) throw fieldError('domainId', 'התחום לא קיים או לא פעיל');
  return d.id;
}

const assertFlagsAllowed = (input: VendorInput, before: { redFlag: boolean; blackFlag: boolean }) => {
  if (access().full) return;
  if ((input.redFlag ?? before.redFlag) !== before.redFlag || (input.blackFlag ?? before.blackFlag) !== before.blackFlag) throw forbidden('אין לך הרשאה לסמן דגלים');
};

export async function createVendor(input: VendorInput) {
  if (!access().full && input.kind !== 'THERAPIST') throw forbidden('אפשר לפתוח רק כרטיס ספק מסוג מטפל');
  assertFlagsAllowed(input, { redFlag: false, blackFlag: false });
  const therapy = THERAPY_KINDS.includes(input.kind);
  if (input.kind === 'THERAPIST' && !input.therapist) throw fieldError('therapist.pricePerSession', 'יש להזין מחיר לפגישה');
  if (therapy && !input.contractFileId) throw fieldError('contractFileId', 'בפתיחת כרטיס של מטפל חובה לצרף חוזה חתום');
  const domainId = await domainFor(input.kind, input.domainId);

  const id = await prisma.$transaction(async (tx) => {
    const v = await tx.vendor.create({
      data: {
        name: input.name, kind: input.kind, domainId, description: input.description,
        redFlag: input.redFlag ?? false, blackFlag: input.blackFlag ?? false, createdByName: currentActorName(),
        contacts: { create: input.contacts },
        therapists: input.kind === 'THERAPIST'
          ? { create: { fullName: input.name, type: 'PRIVATE', phone: input.therapist!.phone, email: input.therapist!.email, pricePerSession: input.therapist!.pricePerSession, active: input.therapist!.active } }
          : undefined,
      },
    });
    if (therapy) {
      // רק קובץ חוזה שעוד לא שויך, ושהעלה אותו אותו משתמש: אי אפשר "לאמץ" קובץ של כרטיס אחר
      const claimed = await tx.fileAsset.updateMany({
        where: { id: input.contractFileId!, category: 'VENDOR_CONTRACT', vendorId: null, treatmentId: null, intakeId: null, requestId: null, uploadedBy: currentActorName() },
        data: { vendorId: v.id },
      });
      if (claimed.count !== 1) throw fieldError('contractFileId', 'קובץ החוזה לא נמצא. יש להעלות אותו שוב');
    }
    return v.id;
  });
  return getVendor(id);
}

export async function updateVendor(id: number, input: VendorInput) {
  const v = await load(id);
  if (input.kind !== v.kind) throw fieldError('kind', 'אי אפשר לשנות את סוג הספק');
  assertFlagsAllowed(input, v);
  const domainId = await domainFor(v.kind, input.domainId, v.domainId);
  await prisma.$transaction(async (tx) => {
    await tx.vendor.update({
      where: { id },
      data: {
        name: input.name, domainId, description: input.description,
        redFlag: input.redFlag ?? v.redFlag, blackFlag: input.blackFlag ?? v.blackFlag,
        contacts: { deleteMany: {}, create: input.contacts },
      },
    });
    const own = v.kind === 'THERAPIST' ? v.therapists[0] : undefined;
    if (own) {
      // שינוי תעריף משפיע רק על שיוכים ודיווחים עתידיים
      await tx.therapist.update({
        where: { id: own.id },
        data: { fullName: input.name, ...(input.therapist ? { phone: input.therapist.phone, email: input.therapist.email, pricePerSession: input.therapist.pricePerSession, active: input.therapist.active } : {}) },
      });
    }
  });
  return getVendor(id);
}

// ---------- מטפלים בתוך ספק מרובה מטפלים ----------

async function loadMulti(id: number) {
  const v = await load(id);
  if (v.kind !== 'MULTI_THERAPIST') throw new AppError(409, 'NOT_MULTI', 'אפשר להוסיף מטפלים רק לספק מרובה מטפלים');
  return v;
}

export async function addTherapist(vendorId: number, input: z.infer<typeof multiTherapistSchema>) {
  await loadMulti(vendorId);
  await prisma.therapist.create({ data: { ...input, type: 'SMAT', vendorId } });
  return getVendor(vendorId);
}

export async function updateTherapist(vendorId: number, therapistId: number, input: z.infer<typeof multiTherapistSchema>) {
  const v = await loadMulti(vendorId);
  if (!v.therapists.some((t) => t.id === therapistId)) throw notFound('המטפל');
  await prisma.therapist.update({ where: { id: therapistId }, data: input });
  return getVendor(vendorId);
}

// ---------- קבצים ----------

/** חוזה שמעלים לפני פתיחת הכרטיס */
export const uploadPendingContract = (data: unknown, name: string) => saveFile({ data, name, category: 'VENDOR_CONTRACT', uploadedBy: currentActorName() });

export async function addVendorFile(vendorId: number, category: string, therapistId: number | null, data: unknown, name: string) {
  const v = await load(vendorId);
  if (!(VENDOR_FILE_CATEGORIES as readonly string[]).includes(category)) throw new AppError(400, 'VALIDATION', 'סוג קובץ לא תקין');
  if (!THERAPY_KINDS.includes(v.kind) && category !== 'VENDOR_CONTRACT') throw new AppError(400, 'VALIDATION', 'קורות חיים ותעודות שייכים למטפלים בלבד');
  if (therapistId !== null && !v.therapists.some((t) => t.id === therapistId)) throw notFound('המטפל');
  // החוזה הוא של הגוף. קורות חיים ותעודות הם של מטפל מסוים
  const owner = category === 'VENDOR_CONTRACT' ? null : therapistId ?? (v.kind === 'THERAPIST' ? v.therapists[0]?.id ?? null : null);
  if (category !== 'VENDOR_CONTRACT' && owner === null) throw new AppError(400, 'VALIDATION', 'יש לבחור מטפל');
  await saveFile({ data, name, category: category as FileCategory, vendorId, therapistId: owner, uploadedBy: currentActorName() });
  return getVendor(vendorId);
}

export async function readVendorFile(vendorId: number, fileId: number) {
  const v = await load(vendorId);
  if (!v.files.some((f) => f.id === fileId)) throw notFound('הקובץ');
  return readFile(fileId);
}

// ---------- מייל הנחיות ----------

/** רשות, לא חובה. בספק מטפל זמין רק אחרי שהועלה חוזה חתום */
export async function sendGuidelines(id: number) {
  const v = await load(id);
  const therapy = THERAPY_KINDS.includes(v.kind);
  if (therapy && !hasContract(v)) throw new AppError(409, 'NO_CONTRACT', 'אפשר לשלוח הנחיות למטפל רק אחרי העלאת חוזה חתום');
  const own = v.kind === 'THERAPIST' ? v.therapists[0] : undefined;
  const contact = v.contacts.find((c) => c.email);
  const address = own?.email || contact?.email || null;
  if (!address) throw new AppError(409, 'NO_EMAIL', 'אין כתובת מייל בכרטיס. הוסיפו מייל למטפל או לאיש קשר');
  const sent = await sendToContact(
    { name: own?.email ? own.fullName : contact?.name ?? v.name, email: address, phone: null },
    therapy ? 'vendor.guidelines.therapist' : 'vendor.guidelines',
    { 'שם הספק': v.name },
    { type: 'VENDOR', id: v.id },
  );
  if (!sent) throw new AppError(409, 'TEMPLATE_OFF', 'תבנית ההודעה כבויה או חסרה');
  await prisma.vendor.update({ where: { id }, data: { guidelinesSentAt: new Date() } });
  return getVendor(id);
}

// ---------- תחומים ----------

async function assertDomainName(name: string, exceptId?: number) {
  if (name === THERAPY_DOMAIN) throw fieldError('name', 'התחום "טיפול" שמור לספקים מסוג מטפל');
  const same = await prisma.vendorDomain.findUnique({ where: { name } });
  if (same && same.id !== exceptId) throw fieldError('name', 'תחום בשם הזה כבר קיים');
}

export async function createDomain(input: z.infer<typeof domainSchema>) {
  await assertDomainName(input.name);
  await prisma.vendorDomain.create({ data: input });
  return vendorMeta();
}

/** תחום לא נמחק: מכבים אותו, וספקים קיימים נשארים עם השם */
export async function updateDomain(id: number, input: z.infer<typeof domainSchema>) {
  if (!(await prisma.vendorDomain.findUnique({ where: { id } }))) throw notFound('התחום');
  await assertDomainName(input.name, id);
  await prisma.vendorDomain.update({ where: { id }, data: input });
  return vendorMeta();
}
