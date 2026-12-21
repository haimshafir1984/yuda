/** תמונות הפעילות לאתר: תמונת כרטיס, תמונה ראשית ותמונת מנחה. קובץ שהוחלף או הוסר נשאר באחסון ולא מוצג */
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { readFile, saveFile } from '../files/fileStore';

const COLUMNS = { card: 'cardImageFileId', main: 'imageFileId', facilitator: 'facilitatorImageFileId' } as const;
const ORIGINALS = { card: 'cardImageOriginalFileId', main: 'imageOriginalFileId', facilitator: 'facilitatorImageOriginalFileId' } as const;
export type ImageKind = keyof typeof COLUMNS;

export const imageKind = (v: string): ImageKind => {
  if (!Object.hasOwn(COLUMNS, v)) throw notFound('התמונה');
  return v as ImageKind;
};

/** נתיב יחסי לבסיס ממשק האתר. הפרמטר v משתנה כשמחליפים תמונה */
export const siteImagePath = (workshopId: number, kind: ImageKind, fileId: number | null) =>
  fileId ? `/activities/${workshopId}/images/${kind}?v=${fileId}` : null;

const workshopOrFail = async (id: number) => {
  const w = await prisma.workshop.findUnique({ where: { id }, select: { cardImageFileId: true, imageFileId: true, facilitatorImageFileId: true, cardImageOriginalFileId: true, imageOriginalFileId: true, facilitatorImageOriginalFileId: true } });
  if (!w) throw notFound('הפעילות');
  return w;
};

const isImage = (data: unknown) => Buffer.isBuffer(data) && (data[0] === 0xff || data[0] === 0x89);

export async function setImage(workshopId: number, kind: ImageKind, data: unknown, name: string) {
  await workshopOrFail(workshopId);
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.workshop.update({ where: { id: workshopId }, data: { [COLUMNS[kind]]: file.id, [ORIGINALS[kind]]: null } });
}

/** המקור שממנו נחתכה התמונה הנוכחית. נשמר אחרי ההעלאה של הקובץ החתוך, לחיתוך מחדש */
export async function setOriginal(workshopId: number, kind: ImageKind, data: unknown, name: string) {
  const w = await workshopOrFail(workshopId);
  if (!w[COLUMNS[kind]]) throw new AppError(409, 'NO_IMAGE', 'אין תמונה לשייך אליה מקור');
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.workshop.update({ where: { id: workshopId }, data: { [ORIGINALS[kind]]: file.id } });
}

export async function readOriginal(workshopId: number, kind: ImageKind) {
  const fileId = (await workshopOrFail(workshopId))[ORIGINALS[kind]];
  if (!fileId) throw notFound('המקור של התמונה');
  return readFile(fileId);
}

export const hasOriginals = (w: { cardImageOriginalFileId: number | null; imageOriginalFileId: number | null; facilitatorImageOriginalFileId: number | null }) =>
  ({ card: !!w.cardImageOriginalFileId, main: !!w.imageOriginalFileId, facilitator: !!w.facilitatorImageOriginalFileId });

export async function removeImage(workshopId: number, kind: ImageKind) {
  await workshopOrFail(workshopId);
  await prisma.workshop.update({ where: { id: workshopId }, data: { [COLUMNS[kind]]: null, [ORIGINALS[kind]]: null } });
}

export async function readImage(workshopId: number, kind: ImageKind) {
  const fileId = (await workshopOrFail(workshopId))[COLUMNS[kind]];
  if (!fileId) throw notFound('התמונה');
  return readFile(fileId);
}
