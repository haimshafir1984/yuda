/**
 * ייבוא רשימת חברים מקובץ CSV.
 *
 * בדיקה מקדימה (לא כותבת כלום):
 *   npm run import:members -w server -- "C:\path\members.csv"
 * כתיבה: חובה לציין מסד נתונים במפורש, כדי לא לכתוב בטעות למסד ההדגמה:
 *   npm run import:members -w server -- "C:\path\members.csv" --apply --db "C:\path\import-demo.db"
 * סטטוס נוסף מהקובץ:  --map-status "חבר מרחוק=INACTIVE"   (אפשר כמה פעמים; ערכים: ACTIVE או INACTIVE)
 * לכלול גם עובדים:    --include-staff
 *
 * הדוח כולל מספרים בלבד. תעודות זהות והטקסטים החופשיים בקובץ לא נקראים.
 */
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const values = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]] : []));
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && ['--db', '--map-status'].includes(args[i - 1])));

async function main() {
  if (!file) throw new Error('חסר נתיב לקובץ CSV');
  const apply = flag('--apply');
  const db = values('--db')[0];
  if (apply && !db) throw new Error('כתיבה דורשת לציין מסד נתונים במפורש: --db <נתיב>. כך לא נכתוב בטעות למסד ההדגמה');
  if (db) process.env.DATABASE_URL = `file:${path.resolve(db)}`;

  const statusMap: Record<string, 'ACTIVE' | 'INACTIVE'> = {};
  for (const pair of values('--map-status')) {
    const [label, status] = pair.split('=');
    if (!label || !['ACTIVE', 'INACTIVE'].includes(status)) throw new Error(`--map-status לא תקין: ${pair}`);
    statusMap[label.trim()] = status as 'ACTIVE' | 'INACTIVE';
  }

  // נטענים אחרי קביעת מסד הנתונים
  const { importMembers } = await import('../services/memberImport');
  const { prisma } = await import('../db');
  try {
    const r = await importMembers(fs.readFileSync(path.resolve(file), 'utf8'), { apply, statusMap, includeStaff: flag('--include-staff'), restoreRemoved: flag('--restore-removed') });
    const skippedTotal = r.skipped.staff + r.skipped.minors + r.skipped.noName + r.skipped.noPhone + r.skipped.badPhone + Object.values(r.skipped.unmappedStatus).reduce((a, b) => a + b, 0);
    console.log([
      apply ? '== נכתב למסד הנתונים ==' : '== בדיקה מקדימה: לא נכתב דבר ==',
      `מסד נתונים: ${process.env.DATABASE_URL ?? 'ברירת המחדל של השרת'}`,
      `שורות בקובץ: ${r.rows}`,
      `${apply ? 'נוצרו' : 'ייווצרו'}: ${r.created}`,
      `כבר קיימים (אותו טלפון ושם): ${r.alreadyExist}`,
      `חברים מהקובץ שהוסרו מהמערכת בעבר: ${r.removedInFile}${r.removedInFile ? (r.restored ? ` (הוחזרו: ${r.restored})` : '  (לא נוצרו מחדש. להחזרה: --restore-removed)') : ''}`,
      `אותו אדם פעמיים בקובץ (אוחדו): ${r.duplicatesInFile}`,
      `נדלגו: ${skippedTotal}`,
      `  עובדים: ${r.skipped.staff}, קטינים: ${r.skipped.minors}, בלי שם: ${r.skipped.noName}, בלי טלפון: ${r.skipped.noPhone}, טלפון לא תקין: ${r.skipped.badPhone}`,
      ...Object.entries(r.skipped.unmappedStatus).map(([k, n]) => `  סטטוס לא מוכר "${k}": ${n}  (אפשר למפות עם --map-status)`),
      `תוקנו: טלפון בלי 0 שהושלם: ${r.fixed.phoneZeroAdded}, מייל נפסל (טעות כתיב): ${r.fixed.emailDropped}, בלי תאריך הצטרפות (נקבע להיום): ${r.fixed.joinDateMissing}, תאריך לידה לא תקין: ${r.fixed.birthYearInvalid}`,
      `אזהרה: חברים שחולקים טלפון (לא יוכלו להירשם באתר): ${r.warnings.sharedPhone}`,
      r.problemRows.length ? `שורות לבדיקה בקובץ (1 = כותרת): ${r.problemRows.slice(0, 200).join(', ')}${r.problemRows.length > 200 ? ' ...' : ''}` : 'אין שורות לבדיקה',
    ].join('\n'));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('הייבוא נכשל:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
