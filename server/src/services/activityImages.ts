/** תמונות הפעילות לאתר: תמונת כרטיס, תמונה ראשית ותמונת מנחה. קובץ שהוחלף או הוסר נשאר באחסון ולא מוצג */
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { readFile, saveFile } from '../files/fileStore';

const COLUMNS = { card: 'cardImageFileId', main: 'imageFileId', facilitator: 'facilitatorImageFileId' } as const;
export type ImageKind = keyof typeof COLUMNS;

export const imageKind = (v: string): ImageKind => {
  if (!Object.hasOwn(COLUMNS, v)) throw notFound('התמונה');
  return v as ImageKind;
};

/** נתיב יחסי לבסיס ממשק האתר. הפרמטר v משתנה כשמחליפים תמונה */
export const siteImagePath = (workshopId: number, kind: ImageKind, fileId: number | null) =>
  fileId ? `/activities/${workshopId}/images/${kind}?v=${fileId}` : null;

const workshopOrFail = async (id: number) => {
  const w = await prisma.workshop.findUnique({ where: { id }, select: { cardImageFileId: true, imageFileId: true, facilitatorImageFileId: true } });
  if (!w) throw notFound('הפעילות');
  return w;
};

const isImage = (data: unknown) => Buffer.isBuffer(data) && (data[0] === 0xff || data[0] === 0x89);

export async function setImage(workshopId: number, kind: ImageKind, data: unknown, name: string) {
  await workshopOrFail(workshopId);
  if (!isImage(data)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  const file = await saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
  await prisma.workshop.update({ where: { id: workshopId }, data: { [COLUMNS[kind]]: file.id } });
}

export async function removeImage(workshopId: number, kind: ImageKind) {
  await workshopOrFail(workshopId);
  await prisma.workshop.update({ where: { id: workshopId }, data: { [COLUMNS[kind]]: null } });
}

export async function readImage(workshopId: number, kind: ImageKind) {
  const fileId = (await workshopOrFail(workshopId))[COLUMNS[kind]];
  if (!fileId) throw notFound('התמונה');
  return readFile(fileId);
}
