import { Prisma, Workshop, WorkshopSession } from '@prisma/client';
import { prisma } from '../db';
import { currentUser } from '../auth/context';
import { LEVEL, MATRIX } from '../auth/permissions';
import { rescheduleWorkshop } from '../messaging/workshopMessages';
import { AppError, notFound } from '../errors';
import { addDays, parseDateOnly, toDateOnly } from '../lib/dates';
import { z } from 'zod';
import { isChoice, questionSchema, sessionSchema, workshopCreateSchema, workshopUpdateSchema } from '../validation';
import { hasOriginals } from './activityImages';
import { parseYoutube, youtubeWatchUrl } from '../lib/youtube';

type WorkshopWithSessions = Workshop & { sessions: WorkshopSession[]; _count?: { registrations: number } };

const sortSessions = <T extends WorkshopSession>(s: T[]) =>
  [...s].sort((a, b) => a.date.getTime() - b.date.getTime() || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.id - b.id);

const REG_STATUSES: string[] = ['PUBLISHED', 'ONGOING'];

/** העברת פעילות שאינה באוויר למצב "חי" היא פרסום: דורשת ניהול, כמו כפתור הפרסום, גם כשהיא נעשית דרך שדה הסטטוס */
function assertMayPublish(from: string, to: string, wasInternal: boolean, isInternal: boolean) {
  const wasPublic = REG_STATUSES.includes(from) && !wasInternal;
  const isPublic = REG_STATUSES.includes(to) && !isInternal;
  const unpublish = wasPublic && to === 'DRAFT';
  if (!((isPublic && !wasPublic) || unpublish)) return;
  const user = currentUser();
  if (user && MATRIX[user.role].workshops < LEVEL.MANAGE)
    throw new AppError(403, 'FORBIDDEN', 'פרסום פעילות או ביטול פרסום דורשים הרשאת ניהול בסדנאות ואירועים');
}

/** מפגשים שבועיים החל מתאריך ההתחלה */
const weeklySessions = (workshopId: number, startDate: string, count: number, startTime: string | null, endTime: string | null) =>
  Array.from({ length: count }, (_, i) => ({ workshopId, date: parseDateOnly(addDays(startDate, i * 7)), startTime, endTime }));

/**
 * שומר רק את הפרטים ששייכים לסוג שנבחר, ומחייב אותם.
 * "סוציאלי" הוא סימון נפרד (isSocial) שמצטרף לכל סוג. activityType='SOCIAL' נשאר לפעילות שאין לה סוג אחר.
 */
function activityData(type: string, v: { fixedType?: string | null; seriesName?: string | null; socialType?: string | null; isSocial?: boolean }) {
  const social = v.isSocial ?? type === 'SOCIAL';
  if (type === 'FIXED' && !v.fixedType) throw new AppError(400, 'VALIDATION', 'יש לבחור את האירוע הקבוע', { fields: { fixedType: 'יש לבחור את האירוע הקבוע' } });
  if (type === 'SERIES' && !v.seriesName) throw new AppError(400, 'VALIDATION', 'יש לבחור את תכנית הסדרה', { fields: { seriesName: 'יש לבחור את תכנית הסדרה' } });
  return {
    activityType: type === 'REGULAR' || type === 'SOCIAL' ? (social ? 'SOCIAL' : 'REGULAR') : type,
    isSocial: social,
    fixedType: type === 'FIXED' ? v.fixedType ?? null : null,
    // אירוע יכול להשתייך לתכנית סדרה גם כשהוא מסוג אחר (חמישי בחצר, חג וכו')
    seriesName: v.seriesName?.trim() || null,
    socialType: social ? v.socialType ?? 'GENERAL' : null,
  };
}

/** לפי האפיון אירוע יכול להיות רק דבר אחד: רגיל, קבוע, של חג או יומולדת לחצר */
function assertOneEventType(kind: string, type: string, holiday: boolean, anniversary: boolean) {
  if (kind === 'EVENT' && [type === 'FIXED', holiday, anniversary].filter(Boolean).length > 1)
    throw new AppError(400, 'VALIDATION', 'אירוע יכול להיות מסוג אחד בלבד', { fields: { activityType: 'אירוע יכול להיות מסוג אחד בלבד' } });
}

export const workshopDto = (w: WorkshopWithSessions) => {
  const sessions = sortSessions(w.sessions);
  return {
    id: w.id,
    kind: w.kind,
    activityType: w.activityType,
    familyType: w.familyType,
    linkedWorkshopId: w.linkedWorkshopId,
    fixedType: w.fixedType,
    seriesName: w.seriesName,
    socialType: w.socialType,
    isSocial: w.isSocial,
    isHoliday: w.isHoliday,
    isAnniversary: w.isAnniversary,
    dayBeforeReminder: w.dayBeforeReminder,
    isInternal: w.isInternal,
    hidden: !!w.hiddenAt,
    coordinatorId: w.coordinatorId,
    name: w.name,
    subtitle: w.subtitle,
    description: w.description,
    facilitator: w.facilitator,
    format: w.format,
    startTime: w.startTime,
    endTime: w.endTime,
    isPaid: w.isPaid,
    price: w.price,
    nationalInsurance: w.nationalInsurance,
    status: w.status,
    // סטטוס משנה "רישום פתוח/סגור" קיים רק במפורסם ובמתקיים כעת (לפי האיפיון)
    registrationApplies: REG_STATUSES.includes(w.status),
    registrationOpen: REG_STATUSES.includes(w.status) && w.registrationOpen,
    registrationRequired: w.registrationMode === 'REQUIRED',
    registrationMode: w.registrationMode,
    autoCloseRegistration: w.autoCloseRegistration,
    priceType: w.priceType,
    excludeParticipantsOfWorkshopId: w.excludeParticipantsOfWorkshopId,
    rejectMessage: w.rejectMessage,
    closedMessage: w.closedMessage,
    completionMessage: w.completionMessage,
    attendanceRequired: w.attendanceRequired,
    hasAcceptance: w.hasAcceptance,
    acceptanceMessage: w.acceptanceMessage,
    genderRestriction: w.genderRestriction,
    minAge: w.minAge,
    maxAge: w.maxAge,
    requireNationalInsurance: w.requireNationalInsurance,
    summary: w.summary,
    facilitatorBio: w.facilitatorBio,
    facilitatorLink: w.facilitatorLink,
    facilitatorIsMember: w.facilitatorIsMember,
    location: w.location,
    audienceNote: w.audienceNote,
    videoUrl: w.videoUrl,
    uniqueTrait1: w.uniqueTrait1,
    uniqueTrait2: w.uniqueTrait2,
    cardImageFileId: w.cardImageFileId,
    originalImages: hasOriginals(w),
    shortDescription: w.shortDescription,
    richDescription: w.richDescription,
    priceNote: w.priceNote,
    bringNote: w.bringNote,
    facilitatorRole: w.facilitatorRole,
    imageFileId: w.imageFileId,
    facilitatorImageFileId: w.facilitatorImageFileId,
    startDate: toDateOnly(sessions[0]?.date),
    endDate: toDateOnly(sessions[sessions.length - 1]?.date),
    sessionCount: sessions.length,
    plannedSessionCount: w.format === 'MULTI' ? w.plannedSessionCount : null,
    registrantCount: w._count?.registrations ?? 0,
  };
};

const withCounts = {
  sessions: true,
  _count: { select: { registrations: { where: { status: 'ACTIVE', member: { hiddenAt: null } } } } },
} satisfies Prisma.WorkshopInclude;

/** "הסרה" והחזרה: הסדנה וההרשמות אליה נשמרות, ורק לא מוצגות */
export async function setHidden(id: number, hidden: boolean) {
  if (!(await prisma.workshop.findUnique({ where: { id } }))) throw notFound('הסדנה');
  await prisma.workshop.update({ where: { id }, data: { hiddenAt: hidden ? new Date() : null } });
  return { ok: true };
}

export interface WorkshopListQuery {
  hidden?: string;
  q?: string;
  status?: string;
  kind?: string;
  sort?: string;
  order?: string;
}

export async function listWorkshops(query: WorkshopListQuery) {
  const where: Prisma.WorkshopWhereInput = {};
  if (query.q?.trim()) {
    where.OR = [{ name: { contains: query.q.trim() } }, { facilitator: { contains: query.q.trim() } }, { subtitle: { contains: query.q.trim() } }];
  }
  if (query.status) where.status = query.status;
  if (query.kind) where.kind = query.kind;
  if (query.hidden === 'true') where.hiddenAt = { not: null };
  const user = currentUser();
  if (user?.role === 'PROGRAM_COORDINATOR') where.coordinatorId = user.id; // רק הפעילויות שלו
  const rows = (await prisma.workshop.findMany({ where, include: withCounts })).map(workshopDto);

  const dir = query.order === 'desc' ? -1 : 1;
  const sort = query.sort ?? 'startDate';
  const cmp = (a: (typeof rows)[number], b: (typeof rows)[number]): number => {
    switch (sort) {
      case 'name':
        return a.name.localeCompare(b.name, 'he');
      case 'registrantCount':
        return a.registrantCount - b.registrantCount;
      case 'price':
        return (a.price ?? 0) - (b.price ?? 0);
      case 'status':
        return a.status.localeCompare(b.status);
      default: // תאריכים חסרים (טיוטות) בסוף
        if (!a.startDate && !b.startDate) return 0;
        if (!a.startDate) return dir; // מוכפל ב-dir בהמשך ולכן תמיד "אחרי"
        if (!b.startDate) return -dir;
        return a.startDate.localeCompare(b.startDate);
    }
  };
  return rows.sort((a, b) => cmp(a, b) * dir);
}

export async function getWorkshop(id: number) {
  const w = await prisma.workshop.findUnique({ where: { id }, include: withCounts });
  if (!w) throw notFound('הסדנה');
  // המרצים מרשימת הספקים: שם בלבד. מחירים נשארים בלשונית הכספים
  const links = await prisma.workshopFacilitator.findMany({ where: { workshopId: id }, orderBy: { id: 'asc' } });
  const vendors = await prisma.vendor.findMany({ where: { id: { in: links.map((x) => x.vendorId) } }, select: { id: true, name: true } });
  return { ...workshopDto(w), lecturers: links.flatMap((x) => vendors.filter((v) => v.id === x.vendorId).map((v) => ({ vendorId: v.id, name: v.name }))) };
}

export async function createWorkshop(input: z.infer<typeof workshopCreateSchema>) {
  const format = input.kind === 'EVENT' ? 'SINGLE' : input.format;
  const count = format === 'MULTI' ? (input.sessionCount ?? 1) : 1;
  assertOneEventType(input.kind, input.activityType, input.isHoliday, input.isAnniversary);
  const created = await prisma.$transaction(async (tx) => {
    const w = await tx.workshop.create({
      data: {
        kind: input.kind,
        ...activityData(input.activityType, input),
        isInternal: input.isInternal,
        isHoliday: input.isHoliday,
        isAnniversary: input.isAnniversary,
        name: input.name,
        subtitle: input.subtitle ?? null,
        description: input.description ?? null,
        facilitator: input.facilitator ?? null,
        format,
        plannedSessionCount: format === 'MULTI' ? count : null,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        isPaid: input.isPaid,
        price: input.isPaid ? input.price ?? null : null,
        priceType: format === 'MULTI' ? input.priceType : 'FIXED',
        // בסדנה תמיד חובה להירשם; ההגדרה הגמישה רלוונטית לאירועים בלבד
        registrationMode: input.kind === 'EVENT' ? input.registrationMode : 'REQUIRED',
        registrationRequired: (input.kind === 'EVENT' ? input.registrationMode : 'REQUIRED') !== 'NOT_NEEDED',
        nationalInsurance: input.nationalInsurance,
      },
    });
    if (input.startDate) {
      await tx.workshopSession.createMany({ data: weeklySessions(w.id, input.startDate, count, input.startTime ?? null, input.endTime ?? null) });
    }
    return w;
  });
  return getWorkshop(created.id);
}

export async function updateWorkshop(id: number, input: z.infer<typeof workshopUpdateSchema>) {
  const existing = await prisma.workshop.findUnique({ where: { id }, include: { sessions: true } });
  if (!existing) throw notFound('הסדנה');
  const internalAfter = input.isInternal ?? existing.isInternal;
  if (internalAfter && input.status === 'PUBLISHED' && existing.status !== 'PUBLISHED')
    throw new AppError(409, 'INTERNAL_ACTIVITY', 'אירוע פנימי לא מתפרסם באתר. כדי לפרסם יש להסיר את הסימון "אירוע פנימי"');
  // פעילות מפורסמת שסומנה כפנימית יורדת מהאתר, וחוזרת לטיוטה עד שמגיע מועדה
  const backToDraft = internalAfter && !existing.isInternal && existing.status === 'PUBLISHED';
  assertMayPublish(existing.status, backToDraft ? 'DRAFT' : input.status ?? existing.status, existing.isInternal, internalAfter && !backToDraft);
  // סדנה מרובת מפגשים שנוצרה בלי תאריך: עם קביעת תאריך ההתחלה נוצרים כל המפגשים
  const generate = existing.format === 'MULTI' && existing.sessions.length === 0 && !!input.startDate && !!existing.plannedSessionCount;

  const isPaid = input.isPaid ?? existing.isPaid;
  if (input.registrationMode && input.registrationMode !== 'REQUIRED' && existing.kind === 'WORKSHOP')
    throw new AppError(422, 'REGISTRATION_MODE', 'בסדנה תמיד חובה להירשם. ההגדרה הגמישה זמינה באירועים בלבד');
  if (input.excludeParticipantsOfWorkshopId) {
    if (input.excludeParticipantsOfWorkshopId === id) throw new AppError(422, 'VALIDATION', 'לא ניתן להגביל לפי הסדנה עצמה');
    if (!(await prisma.workshop.findUnique({ where: { id: input.excludeParticipantsOfWorkshopId } }))) throw new AppError(404, 'WORKSHOP_NOT_FOUND', 'הסדנה שנבחרה להגבלה לא נמצאה');
  }
  if (input.activityType !== undefined || input.isHoliday !== undefined || input.isAnniversary !== undefined)
    assertOneEventType(existing.kind, input.activityType ?? existing.activityType, input.isHoliday ?? existing.isHoliday, input.isAnniversary ?? existing.isAnniversary);
  await prisma.$transaction(async (tx) => {
    await tx.workshop.update({
      where: { id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...((input.activityType !== undefined || input.fixedType !== undefined || input.seriesName !== undefined || input.socialType !== undefined || input.isSocial !== undefined) &&
          activityData(input.activityType ?? existing.activityType, {
            fixedType: input.fixedType !== undefined ? input.fixedType : existing.fixedType,
            seriesName: input.seriesName !== undefined ? input.seriesName : existing.seriesName,
            socialType: input.socialType !== undefined ? input.socialType : existing.socialType,
            isSocial: input.isSocial ?? (input.activityType !== undefined ? input.activityType === 'SOCIAL' : existing.isSocial),
          })),
        ...(input.isInternal !== undefined && { isInternal: input.isInternal }),
        ...(input.isHoliday !== undefined && { isHoliday: input.isHoliday }),
        ...(input.isAnniversary !== undefined && { isAnniversary: input.isAnniversary }),
        ...(input.dayBeforeReminder !== undefined && { dayBeforeReminder: input.dayBeforeReminder }),
        ...(input.attendanceRequired !== undefined && { attendanceRequired: input.attendanceRequired }),
        ...(input.hasAcceptance !== undefined && { hasAcceptance: input.hasAcceptance }),
        ...(input.acceptanceMessage !== undefined && { acceptanceMessage: input.acceptanceMessage }),
        // פתיחת ההרשמה מכבה את רשימת ההמתנה
        ...(input.registrationOpen === true && { waitlistEnabled: false }),
        ...(input.coordinatorId !== undefined && { coordinatorId: input.coordinatorId }),
        ...(input.subtitle !== undefined && { subtitle: input.subtitle }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.facilitator !== undefined && { facilitator: input.facilitator }),
        ...(input.startTime !== undefined && { startTime: input.startTime }),
        ...(input.endTime !== undefined && { endTime: input.endTime }),
        ...(input.isPaid !== undefined && { isPaid }),
        ...((input.price !== undefined || input.isPaid !== undefined) && {
          price: isPaid ? input.price ?? existing.price : null,
        }),
        ...(input.nationalInsurance !== undefined && { nationalInsurance: input.nationalInsurance }),
        ...(input.status !== undefined && { status: input.status }),
        ...(input.registrationOpen !== undefined && { registrationOpen: input.registrationOpen }),
        // בטיוטה, בהסתיים ובבוטל אין סטטוס משנה: הרישום סגור
        ...(input.status !== undefined && !REG_STATUSES.includes(input.status) && { registrationOpen: false }),
        // מעבר לסטטוס שבו הרישום רלוונטי פותח אותו כברירת מחדל, אלא אם נבחר אחרת
        ...(input.status !== undefined && REG_STATUSES.includes(input.status) && !REG_STATUSES.includes(existing.status) && input.registrationOpen === undefined && { registrationOpen: true }),
        ...(input.registrationMode !== undefined && { registrationMode: input.registrationMode, registrationRequired: input.registrationMode !== 'NOT_NEEDED' }),
        ...(backToDraft && { status: 'DRAFT' }),
        ...(input.autoCloseRegistration !== undefined && { autoCloseRegistration: input.autoCloseRegistration }),
        ...(input.priceType !== undefined && { priceType: input.priceType }),
        ...(input.excludeParticipantsOfWorkshopId !== undefined && { excludeParticipantsOfWorkshopId: input.excludeParticipantsOfWorkshopId }),
        ...(input.rejectMessage !== undefined && { rejectMessage: input.rejectMessage }),
        ...(input.closedMessage !== undefined && { closedMessage: input.closedMessage }),
        ...(input.completionMessage !== undefined && { completionMessage: input.completionMessage }),
        ...(input.genderRestriction !== undefined && { genderRestriction: input.genderRestriction }),
        ...(input.minAge !== undefined && { minAge: input.minAge }),
        ...(input.maxAge !== undefined && { maxAge: input.maxAge }),
        ...(input.requireNationalInsurance !== undefined && { requireNationalInsurance: input.requireNationalInsurance }),
        ...(input.summary !== undefined && { summary: input.summary }),
        ...(input.facilitatorBio !== undefined && { facilitatorBio: input.facilitatorBio }),
        ...(input.facilitatorLink !== undefined && { facilitatorLink: input.facilitatorLink }),
        ...(input.facilitatorIsMember !== undefined && { facilitatorIsMember: input.facilitatorIsMember }),
        ...(input.location !== undefined && { location: input.location }),
        ...(input.audienceNote !== undefined && { audienceNote: input.audienceNote }),
        ...(input.videoUrl !== undefined && { videoUrl: normalizeVideo(input.videoUrl) }),
        ...(input.uniqueTrait1 !== undefined && { uniqueTrait1: input.uniqueTrait1 }),
        ...(input.uniqueTrait2 !== undefined && { uniqueTrait2: input.uniqueTrait2 }),
        ...(input.shortDescription !== undefined && { shortDescription: input.shortDescription }),
        ...(input.richDescription !== undefined && { richDescription: input.richDescription }),
        ...(input.priceNote !== undefined && { priceNote: input.priceNote }),
        ...(input.bringNote !== undefined && { bringNote: input.bringNote }),
        ...(input.facilitatorRole !== undefined && { facilitatorRole: input.facilitatorRole }),
      },
    });

    if (generate) {
      await tx.workshopSession.createMany({
        data: weeklySessions(id, input.startDate!, existing.plannedSessionCount!, input.startTime ?? existing.startTime, input.endTime ?? existing.endTime),
      });
    }

    // בסדנה/אירוע חד-פעמי, תאריך ושעות הכרטיס משקפים את המפגש היחיד
    if (existing.format === 'SINGLE' && (input.startDate !== undefined || input.startTime !== undefined || input.endTime !== undefined)) {
      const single = sortSessions(existing.sessions)[0];
      if (single) {
        await tx.workshopSession.update({
          where: { id: single.id },
          data: {
            ...(input.startDate && { date: parseDateOnly(input.startDate) }),
            ...(input.startTime !== undefined && { startTime: input.startTime }),
            ...(input.endTime !== undefined && { endTime: input.endTime }),
          },
        });
      } else if (input.startDate) {
        await tx.workshopSession.create({
          data: {
            workshopId: id,
            date: parseDateOnly(input.startDate),
            startTime: input.startTime ?? existing.startTime,
            endTime: input.endTime ?? existing.endTime,
          },
        });
      }
    }
  });
  // שינוי מועד, שעה או חובת רישום מזיז את התזכורות של כל מי שרשום
  if (generate || input.startDate !== undefined || input.startTime !== undefined || input.registrationMode !== undefined) await rescheduleWorkshop(id);
  return getWorkshop(id);
}

// ---------- מפגשים ----------

export async function listSessions(workshopId: number) {
  await getWorkshop(workshopId);
  const [sessions, registered] = await Promise.all([
    prisma.workshopSession.findMany({
      where: { workshopId },
      include: { attendance: { where: { registration: { status: 'ACTIVE' } } }, guestAttendance: { where: { guest: { registration: { status: 'ACTIVE' } } } } },
    }),
    // מי שצריך לסמן: נרשמים פעילים ומאושרים, ובערב הורים גם האורחים שלהם
    prisma.registration.findMany({ where: { workshopId, status: 'ACTIVE', OR: [{ approval: null }, { approval: 'APPROVED' }] }, include: { _count: { select: { guests: true } }, workshop: { select: { familyType: true } } } }),
  ]);
  const expected = registered.reduce((n, r) => n + 1 + (r.workshop.familyType === 'PARENTS_EVENING' ? r._count.guests : 0), 0);
  return sortSessions(sessions).map((s, i) => ({
    id: s.id,
    number: i + 1,
    date: toDateOnly(s.date)!,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.title,
    summary: s.summary,
    attendanceRecorded: s.attendance.length > 0,
    expectedCount: expected,
    markedCount: s.attendance.length + s.guestAttendance.length,
    presentCount: s.attendance.filter((a) => a.status === 'PRESENT').length,
    absentCount: s.attendance.filter((a) => a.status === 'ABSENT').length,
  }));
}

/** טקסטים לאתר בלבד: לא משנה מועדים ולכן לא מתזמן מחדש */
export async function setSessionTexts(workshopId: number, items: { id: number; title?: string; summary?: string }[]) {
  const own = new Set((await prisma.workshopSession.findMany({ where: { workshopId }, select: { id: true } })).map((s) => s.id));
  if (items.some((i) => !own.has(i.id))) throw notFound('המפגש');
  await prisma.$transaction(items.map((i) => prisma.workshopSession.update({ where: { id: i.id }, data: { title: i.title || null, summary: i.summary || null } })));
}

export async function addSession(workshopId: number, input: z.infer<typeof sessionSchema>) {
  const w = await prisma.workshop.findUnique({ where: { id: workshopId }, include: { sessions: true } });
  if (!w) throw notFound('הסדנה');
  if (w.format === 'SINGLE' && w.sessions.length > 0)
    throw new AppError(409, 'SINGLE_SESSION_ONLY', 'סדנה או אירוע חד-פעמיים כוללים מפגש אחד בלבד');
  const created = await prisma.workshopSession.create({
    data: {
      workshopId,
      date: parseDateOnly(input.date),
      startTime: input.startTime ?? w.startTime,
      endTime: input.endTime ?? w.endTime,
    },
  });
  await rescheduleWorkshop(workshopId);
  return created;
}

export async function updateSession(sessionId: number, input: z.infer<typeof sessionSchema>) {
  const s = await prisma.workshopSession.findUnique({ where: { id: sessionId } });
  if (!s) throw notFound('המפגש');
  if (input.startTime && input.endTime && input.endTime <= input.startTime)
    throw new AppError(400, 'VALIDATION', 'שעת הסיום חייבת להיות אחרי שעת ההתחלה');
  const updated = await prisma.workshopSession.update({
    where: { id: sessionId },
    data: { date: parseDateOnly(input.date), startTime: input.startTime ?? null, endTime: input.endTime ?? null },
  });
  await rescheduleWorkshop(updated.workshopId);
  return updated;
}

export async function deleteSession(sessionId: number) {
  const s = await prisma.workshopSession.findUnique({
    where: { id: sessionId },
    include: { workshop: true, _count: { select: { attendance: true } } },
  });
  if (!s) throw notFound('המפגש');
  if (s._count.attendance > 0) throw new AppError(409, 'HAS_ATTENDANCE', 'לא ניתן להסיר מפגש שתועדה בו נוכחות');
  if (s.workshop.format === 'SINGLE') throw new AppError(409, 'SINGLE_SESSION_ONLY', 'לא ניתן להסיר את המפגש היחיד של סדנה או אירוע חד-פעמיים');
  await prisma.workshopSession.delete({ where: { id: sessionId } });
  await rescheduleWorkshop(s.workshopId);
}

// ---------- שאלות הרשמה ----------

const questionInclude = { options: { orderBy: { sortOrder: 'asc' as const } } };

export async function listQuestions(workshopId: number) {
  await getWorkshop(workshopId);
  const qs = await prisma.workshopQuestion.findMany({
    where: { workshopId },
    orderBy: { sortOrder: 'asc' },
    include: { ...questionInclude, _count: { select: { answers: true } } },
  });
  return qs.map((q) => ({
    id: q.id,
    text: q.text,
    type: q.type,
    required: q.required,
    answerCount: q._count.answers,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  }));
}

export async function addQuestion(workshopId: number, input: z.infer<typeof questionSchema>) {
  await getWorkshop(workshopId);
  const max = await prisma.workshopQuestion.aggregate({ where: { workshopId }, _max: { sortOrder: true } });
  await prisma.workshopQuestion.create({
    data: {
      workshopId,
      text: input.text,
      type: input.type,
      required: input.required,
      sortOrder: (max._max.sortOrder ?? 0) + 1,
      options: isChoice(input.type) ? { create: input.options.map((o, i) => ({ label: o.label, sortOrder: i })) } : undefined,
    },
  });
  return listQuestions(workshopId);
}

export async function updateQuestion(questionId: number, input: z.infer<typeof questionSchema>) {
  const q = await prisma.workshopQuestion.findUnique({
    where: { id: questionId },
    include: { options: { include: { _count: { select: { answers: true } } } }, _count: { select: { answers: true } } },
  });
  if (!q) throw notFound('השאלה');
  if (q.type !== input.type && q._count.answers > 0)
    throw new AppError(409, 'HAS_ANSWERS', 'לא ניתן לשנות את סוג השאלה לאחר שנמסרו עליה תשובות');

  await prisma.$transaction(async (tx) => {
    await tx.workshopQuestion.update({ where: { id: questionId }, data: { text: input.text, type: input.type, required: input.required } });
    const keepIds = isChoice(input.type) ? input.options.filter((o) => o.id).map((o) => o.id!) : [];
    for (const old of q.options) {
      if (keepIds.includes(old.id)) continue;
      if (old._count.answers > 0) throw new AppError(409, 'HAS_ANSWERS', `לא ניתן להסיר את האפשרות "${old.label}" כי נבחרה בהרשמות קיימות`);
      await tx.questionOption.delete({ where: { id: old.id } });
    }
    if (isChoice(input.type)) {
      for (const [i, o] of input.options.entries()) {
        if (o.id && q.options.some((x) => x.id === o.id)) await tx.questionOption.update({ where: { id: o.id }, data: { label: o.label, sortOrder: i } });
        else await tx.questionOption.create({ data: { questionId, label: o.label, sortOrder: i } });
      }
    }
  });
  return listQuestions(q.workshopId);
}

export async function deleteQuestion(questionId: number) {
  const q = await prisma.workshopQuestion.findUnique({ where: { id: questionId }, include: { _count: { select: { answers: true } } } });
  if (!q) throw notFound('השאלה');
  if (q._count.answers > 0) throw new AppError(409, 'HAS_ANSWERS', 'לא ניתן למחוק שאלה שנמסרו עליה תשובות');
  await prisma.workshopQuestion.delete({ where: { id: questionId } });
}

/** קישור או קוד הטמעה של יוטיוב נשמרים כקישור תקני. כל דבר אחר נדחה */
function normalizeVideo(raw: string | null): string | null {
  if (!raw) return null;
  const y = parseYoutube(raw);
  if (!y) throw new AppError(400, 'VALIDATION', 'הסרטון חייב להיות מיוטיוב: קישור או קוד הטמעה', { fields: { videoUrl: 'קישור או קוד הטמעה של סרטון יוטיוב' } });
  return youtubeWatchUrl(y.id) + (/\/shorts\//i.test(raw) ? '#shorts' : '');
}
