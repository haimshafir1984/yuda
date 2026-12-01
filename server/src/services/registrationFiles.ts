/** קבצים שמצורפים כתשובה לשאלת הרשמה. כל קובץ קשור לפעילות ולחבר, ואפשר לצרף אותו להרשמה אחת בלבד */
import { Prisma } from '@prisma/client';
import { currentUser } from '../auth/context';
import { LEVEL, MATRIX } from '../auth/permissions';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { readFile, saveFile } from '../files/fileStore';

const CATEGORY = 'REGISTRATION_ANSWER';
const MAX_PER_MEMBER = 10;

export async function uploadAnswerFile(workshopId: number, memberId: number, data: unknown, name: string, uploadedBy: string | null) {
  if (!(await prisma.workshopQuestion.count({ where: { workshopId, type: 'FILE' } })))
    throw new AppError(409, 'NO_FILE_QUESTION', 'בפעילות הזאת אין שאלה שדורשת קובץ');
  if (!(await prisma.member.findUnique({ where: { id: memberId }, select: { id: true } }))) throw notFound('החבר');
  if ((await prisma.fileAsset.count({ where: { category: CATEGORY, answerWorkshopId: workshopId, answerMemberId: memberId } })) >= MAX_PER_MEMBER)
    throw new AppError(429, 'TOO_MANY_FILES', 'הועלו יותר מדי קבצים לפעילות הזאת. אפשר לפנות אלינו');
  const file = await saveFile({ data, name, category: CATEGORY, answerWorkshopId: workshopId, answerMemberId: memberId, uploadedBy });
  return { id: file.id, name: file.name };
}

/** הקובץ שנשלח בתשובה חייב להיות של אותו חבר ואותה פעילות, ולא משויך כבר להרשמה אחרת. מחזיר את שמו */
export async function assertAnswerFile(db: Prisma.TransactionClient, fileId: number, workshopId: number, memberId: number, questionId: number) {
  const file = await db.fileAsset.findUnique({ where: { id: fileId } });
  const ok = !!file && file.category === CATEGORY && file.answerWorkshopId === workshopId && file.answerMemberId === memberId && !(await db.registrationAnswer.count({ where: { fileId } }));
  if (!ok) throw new AppError(422, 'ANSWERS_INVALID', 'יש להעלות את הקובץ מחדש', { errors: { [questionId]: 'יש להעלות את הקובץ מחדש' } });
  return file!.originalName;
}

/** הורדה: מי שעורך סדנאות ואירועים, ורק קובץ שצורף להרשמה הזאת */
export async function readAnswerFile(registrationId: number, fileId: number) {
  const user = currentUser();
  if (user && MATRIX[user.role].workshops < LEVEL.EDIT) throw new AppError(403, 'FORBIDDEN', 'אין לך הרשאה להוריד קבצים של נרשמים');
  if (!(await prisma.registrationAnswer.count({ where: { registrationId, fileId } }))) throw notFound('הקובץ');
  return readFile(fileId);
}
