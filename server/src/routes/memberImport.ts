/**
 * מסך ייבוא החברים: בדיקה מקדימה, ואישור שכותב רק אם התוצאה זהה לבדיקה, אחרי גיבוי של המסד.
 * דורש הרשאת ניהול באזור "חברים". הקובץ מגיע כטקסט בגוף הבקשה ולא נשמר.
 * הגוף כאן עד 5MB (בשאר המערכת 1MB), והפרסר שלו פועל אחרי ההזדהות וההרשאה.
 */
import express, { Request, Router } from 'express';
import { z } from 'zod';
import { logEvent } from '../auth/accessLog';
import { currentUser } from '../auth/context';
import { backupDatabase } from '../files/dbBackup';
import { AppError } from '../errors';
import { asyncHandler } from '../http';
import { importMembers } from '../services/memberImport';

export const MAX_IMPORT_BYTES = '5mb';
export const memberImportRouter = Router();
const body = express.json({ limit: MAX_IMPORT_BYTES });

const fileSchema = z.object({
  csv: z.string({ required_error: 'יש לצרף קובץ' }).min(1, 'הקובץ ריק'),
  statusMap: z.record(z.enum(['ACTIVE', 'INACTIVE'])).optional(),
});

memberImportRouter.post('/members/import/preview', body, asyncHandler(async (req, res) => {
  const { csv, statusMap } = fileSchema.parse(req.body);
  res.json(await importMembers(csv, { apply: false, statusMap }));
}));

memberImportRouter.post('/members/import', body, asyncHandler(async (req: Request, res) => {
  const { csv, statusMap, expectedCreated } = fileSchema.extend({ expectedCreated: z.number({ required_error: 'חסר מספר החברים שאושר' }).int().min(0) }).parse(req.body);
  // המסד או הקובץ השתנו מאז הבדיקה המקדימה: לא כותבים משהו שהמשתמש לא ראה
  const plan = await importMembers(csv, { apply: false, statusMap });
  if (plan.created !== expectedCreated) throw new AppError(409, 'IMPORT_CHANGED', `מאז הבדיקה המקדימה התוצאה השתנתה (${plan.created} חברים במקום ${expectedCreated}). יש לבדוק שוב`);
  const backup = plan.created > 0 ? await backupDatabase('members-import') : null;
  const report = await importMembers(csv, { apply: true, statusMap });
  await logEvent('MEMBERS_IMPORTED', currentUser(), `נוצרו ${report.created} חברים. גיבוי: ${backup ?? 'לא נדרש'}`, req.ip);
  res.status(201).json({ ...report, backup });
}));
