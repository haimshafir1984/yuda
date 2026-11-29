/**
 * גיבוי: עותק עקבי של בסיס הנתונים (גם כשהמערכת פעילה) ושל הקבצים שהועלו.
 * הגיבוי מכיל מידע רגיש ואינו מוצפן: חובה להעביר אותו לאחסון מוצפן ונפרד מהשרת.
 * שימוש: npm run backup -w server   (בשרת בנוי: node dist/cli/backup.js)
 */
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../db';
import { uploadsDir } from '../files/fileStore';

/** תיקיית בסיס הנתונים. נתיב יחסי ב-DATABASE_URL מחושב ביחס לתיקיית prisma */
function databaseDir() {
  const url = process.env.DATABASE_URL ?? 'file:./crm.db';
  return path.dirname(path.resolve(__dirname, '../../prisma', url.replace(/^file:/, '')));
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.resolve(process.env.BACKUP_DIR || path.join(databaseDir(), 'backups'), stamp);
  await fs.mkdir(target, { recursive: true });
  const dbCopy = path.join(target, 'crm.db');
  await prisma.$executeRawUnsafe(`VACUUM INTO '${dbCopy.replace(/'/g, "''")}'`);
  let files = 0;
  const uploads = uploadsDir();
  if (await fs.stat(uploads).then(() => true, () => false)) {
    await fs.cp(uploads, path.join(target, 'uploads'), { recursive: true });
    files = (await fs.readdir(path.join(target, 'uploads'))).length;
  }
  const size = (await fs.stat(dbCopy)).size;
  console.log(`Backup created: ${target}\n  database: ${Math.round(size / 1024)} KB\n  uploaded files: ${files}`);
}

main()
  .catch((e) => {
    console.error('Backup failed:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
