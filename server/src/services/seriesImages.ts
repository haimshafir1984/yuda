/** תמונות סדרת צא ולמד לאתר: כרטיס ותמונה ראשית, כמו בפעילות. קובץ שהוחלף או הוסר נשאר באחסון ולא מוצג */
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { readFile, saveFile } from '../files/fileStore';

const COLUMNS = { card: 'cardImageFileId', main: 'imageFileId' } as const;
const ORIGINALS = { card: 'cardImageOriginalFileId', main: 'imageOriginalFileId' } as const;
export type SeriesImageKind = keyof typeof COLUMNS;

export const seriesImageKind = (v: string): SeriesImageKind => {
  if (!Object.hasOwn(COLUMNS, v)) throw notFound('התמונה');
  return v as SeriesImageKind;
};

/** נתיב יחסי לבסיס ממשק האתר. הפרמטר v משתנה כשמחליפים תמונה */
export const seriesImagePath = (seriesId: number, kind: SeriesImageKind, fileId: number | null) =>
  fileId ? `/study/series/${seriesId}/images/${kind}?v=${fileId}` : null;

const seriesOrFail = async (id: number) => {
  const s = await prisma.studySeries.findUnique({ where: { id }, select: { status: true, hiddenAt: true, cardImageFileId: true, imageFileId: true, cardImageOriginalFileId: true, imageOriginalFileId: true } });
  if (!s) throw notFound('הסדרה');
  return s;
};

const save = (data: unknown, name: string) => {
  if (!Buffer.isBuffer(data) || (data[0] !== 0xff && data[0] !== 0x89)) throw new AppError(415, 'FILE_TYPE', 'אפשר להעלות רק תמונת JPG או PNG');
  return saveFile({ data, name, category: 'ACTIVITY_IMAGE', uploadedBy: currentActorName() });
};

export async function setImage(id: number, kind: SeriesImageKind, data: unknown, name: string) {
  await seriesOrFail(id);
  const file = await save(data, name);
  await prisma.studySeries.update({ where: { id }, data: { [COLUMNS[kind]]: file.id, [ORIGINALS[kind]]: null } });
}

export async function setOriginal(id: number, kind: SeriesImageKind, data: unknown, name: string) {
  const s = await seriesOrFail(id);
  if (!s[COLUMNS[kind]]) throw new AppError(409, 'NO_IMAGE', 'אין תמונה לשייך אליה מקור');
  const file = await save(data, name);
  await prisma.studySeries.update({ where: { id }, data: { [ORIGINALS[kind]]: file.id } });
}

export async function removeImage(id: number, kind: SeriesImageKind) {
  await seriesOrFail(id);
  await prisma.studySeries.update({ where: { id }, data: { [COLUMNS[kind]]: null, [ORIGINALS[kind]]: null } });
}

export async function readOriginal(id: number, kind: SeriesImageKind) {
  const fileId = (await seriesOrFail(id))[ORIGINALS[kind]];
  if (!fileId) throw notFound('המקור של התמונה');
  return readFile(fileId);
}

/** לאתר: רק סדרה שפורסמה ולא הוסרה */
export async function readImage(id: number, kind: SeriesImageKind, forSite = false) {
  const s = await seriesOrFail(id);
  const fileId = s[COLUMNS[kind]];
  if (!fileId || (forSite && (s.status === 'DRAFT' || s.hiddenAt))) throw notFound('התמונה');
  return readFile(fileId);
}
