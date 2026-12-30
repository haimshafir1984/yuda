/** כרטיסי סדנת "בקרוב": פרסום, רשימת מתעניינים והודעה אחת להם כשנפתח רישום */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { currentActorName } from '../auth/context';
import { readFile, saveFile } from '../files/fileStore';
import { deliver } from '../messaging/messageService';
import { renderText } from '../messaging/templates';

export const soonSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם').max(120),
  line2: z.string().trim().max(200).nullish().transform((v) => v || null),
  line3: z.string().trim().max(200).nullish().transform((v) => v || null),
});
export const publishSchema = z.object({ published: z.boolean() });
export const soonSendSchema = z.object({
  channel: z.enum(['SMS', 'EMAIL'], { errorMap: () => ({ message: 'יש לבחור איך תישלח ההודעה' }) }),
  text: z.string().trim().min(1, 'יש לכתוב את נוסח ההודעה').max(1000),
});

const include = { interests: { where: { member: { hiddenAt: null } }, include: { member: true }, orderBy: { createdAt: 'asc' as const } } };

async function load(id: number) {
  const c = await prisma.soonCard.findUnique({ where: { id }, include });
  if (!c) throw notFound('הכרטיס');
  return c;
}

const dto = (c: Awaited<ReturnType<typeof load>>) => ({
  id: c.id, name: c.name, line2: c.line2, line3: c.line3, imageFileId: c.imageFileId, hasOriginal: !!c.imageOriginalFileId, published: c.published, sentAt: c.sentAt, sentChannel: c.sentChannel, sentText: c.sentText,
  interested: c.interests.map((i) => ({ memberId: i.memberId, memberName: `${i.member.firstName} ${i.member.lastName}`, phone: i.member.phone })),
});

export const listSoon = async () => (await prisma.soonCard.findMany({ include, orderBy: { id: 'desc' } })).map(dto);

export async function createSoon(input: z.infer<typeof soonSchema>) {
  const c = await prisma.soonCard.create({ data: input });
  return dto(await load(c.id));
}
export async function updateSoon(id: number, input: z.infer<typeof soonSchema>) {
  await load(id);
  await prisma.soonCard.update({ where: { id }, data: input });
  return dto(await load(id));
}

export async function setPublished(id: number, published: boolean) {
  const c = await load(id);
  if (published && c.sentAt) throw new AppError(409, 'ALREADY_SENT', 'ההודעה למתעניינים כבר נשלחה, והכרטיס לא חוזר לפרסום');
  await prisma.soonCard.update({ where: { id }, data: { published } });
  return dto(await load(id));
}

/** שולחים פעם אחת. אחרי השליחה הכרטיס יורד מפרסום ואי אפשר להוסיף מתעניינים */
export async function sendToInterested(id: number, input: z.infer<typeof soonSendSchema>) {
  const c = await load(id);
  if (!c.interests.length) throw new AppError(409, 'NO_INTERESTED', 'אין מתעניינים לשלוח אליהם');
  // סימון לפני השליחה, כדי ששתי לחיצות לא ישלחו פעמיים
  const { count } = await prisma.soonCard.updateMany({ where: { id, sentAt: null }, data: { sentAt: new Date(), sentChannel: input.channel, sentText: input.text, published: false } });
  if (!count) throw new AppError(409, 'ALREADY_SENT', 'ההודעה כבר נשלחה');
  let sent = 0;
  for (const { member } of c.interests) {
    const to = input.channel === 'EMAIL' ? member.email : member.phone;
    const row = await prisma.outboxMessage.create({
      data: {
        memberId: member.id, channel: input.channel, toAddress: to, subject: input.channel === 'EMAIL' ? `נפתח רישום: ${c.name}` : null,
        body: renderText(input.text, { שם: member.firstName, פעילות: c.name }),
        status: to ? 'QUEUED' : 'SKIPPED', error: to ? null : 'לחבר אין כתובת בערוץ שנבחר', relatedType: 'SOON', relatedId: id,
      },
    });
    if (to && (await deliver(row.id))?.status === 'SENT') sent += 1;
  }
  return { ...dto(await load(id)), result: { sent, notSent: c.interests.length - sent } };
}

/** נתיב יחסי לבסיס ממשק האתר. הפרמטר v משתנה כשמחליפים תמונה */
const imagePath = (id: number, fileId: number | null) => (fileId ? `/soon/${id}/image?v=${fileId}` : null);

export async function publicSoon() {
  const rows = await prisma.soonCard.findMany({ where: { published: true, sentAt: null }, select: { id: true, name: true, line2: true, line3: true, imageFileId: true }, orderBy: { id: 'desc' } });
  // cardImage: המבנה שהאתר מצפה לו. image נשאר לתאימות לאחור (אותה תמונה)
  return rows.map(({ imageFileId, ...c }) => ({ ...c, image: imagePath(c.id, imageFileId), cardImage: imageFileId ? `/soon/${c.id}/images/card?v=${imageFileId}` : null }));
}

const isImage = (data: unknown) => Buffer.isBuffer(data) && (data[0] === 0xff || data[0] === 0x89);

export async function setImage(id: number, data: unknown, name: string) {
  await load(id);
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.soonCard.update({ where: { id }, data: { imageFileId: file.id, imageOriginalFileId: null } });
  return dto(await load(id));
}

/** המקור שממנו נחתכה התמונה, לחיתוך מחדש */
export async function setOriginal(id: number, data: unknown, name: string) {
  const c = await load(id);
  if (!c.imageFileId) throw new AppError(409, 'NO_IMAGE', 'אין תמונה לשייך אליה מקור');
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.soonCard.update({ where: { id }, data: { imageOriginalFileId: file.id } });
  return dto(await load(id));
}

export async function readOriginal(id: number) {
  const c = await load(id);
  if (!c.imageOriginalFileId) throw notFound('המקור של התמונה');
  return readFile(c.imageOriginalFileId);
}

export async function removeImage(id: number) {
  await load(id);
  await prisma.soonCard.update({ where: { id }, data: { imageFileId: null, imageOriginalFileId: null } });
  return dto(await load(id));
}

/** לצוות: כל כרטיס. לאתר: רק כרטיס מפורסם שההודעה עליו לא נשלחה */
export async function readImage(id: number, forSite: boolean) {
  const c = await load(id);
  if (!c.imageFileId || (forSite && (!c.published || c.sentAt))) throw notFound('התמונה');
  return readFile(c.imageFileId);
}

export async function addInterest(cardId: number, memberId: number) {
  const c = await load(cardId);
  if (c.hiddenAt) throw notFound('הכרטיס');
  if (!c.published || c.sentAt) throw new AppError(409, 'NOT_AVAILABLE', 'אי אפשר להצטרף לרשימת המתעניינים של סדנה זו');
  const key = { cardId, memberId };
  await prisma.soonInterest.upsert({ where: { cardId_memberId: key }, create: key, update: {} });
  return { ok: true };
}
