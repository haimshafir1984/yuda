/** גיבוי עקבי של בסיס הנתונים לפני פעולה שכותבת הרבה נתונים. מחזיר את שם הקובץ בלבד */
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../db';

/** תיקיית בסיס הנתונים. נתיב יחסי ב-DATABASE_URL מחושב ביחס לתיקיית prisma */
function databaseDir() {
  const url = process.env.DATABASE_URL ?? 'file:./crm.db';
  return path.dirname(path.resolve(__dirname, '../../prisma', url.replace(/^file:/, '')));
}

export async function backupDatabase(label: string): Promise<string> {
  const dir = path.resolve(process.env.BACKUP_DIR || path.join(databaseDir(), 'backups'));
  await fs.mkdir(dir, { recursive: true });
  const name = `crm-before-${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  await prisma.$executeRawUnsafe(`VACUUM INTO '${path.join(dir, name).replace(/'/g, "''")}'`);
  return name;
}
