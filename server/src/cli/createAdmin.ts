/**
 * יצירת מנהל מערכת, או קישור הפעלה חדש למנהל קיים (למשל אם איבד את הטלפון).
 * רץ רק על השרת עצמו. שימוש:
 *   npm run create-admin -w server -- "שם מלא" name@example.org
 *   (בשרת בנוי: node dist/cli/createAdmin.js "שם מלא" name@example.org)
 */
import { createAccount, createUserSchema, reissueInvite } from '../auth/accountService';
import { configErrors, isReal } from '../auth/config';
import { rolesOf, withRoles } from '../auth/roles';
import { prisma } from '../db';

async function main() {
  const [name, email] = process.argv.slice(2);
  if (!isReal()) throw new Error('הפקודה פועלת רק כש-AUTH_MODE=real');
  const problems = configErrors();
  if (problems.length) throw new Error(problems.join('\n'));
  if (!name || !email) throw new Error('שימוש: create-admin "שם מלא" name@example.org');

  const existing = await prisma.appUser.findUnique({ where: { email: email.trim().toLowerCase() }, include: withRoles });
  if (existing && !rolesOf(existing).includes('GENERAL_MANAGER')) throw new Error('המייל שייך למשתמש שאינו מנהל');
  const result = existing
    ? await reissueInvite(existing.id, null)
    : await createAccount(createUserSchema.parse({ name, email, role: 'GENERAL_MANAGER' }), null);
  console.log(`\nקישור הפעלה (תקף 48 שעות, לשימוש חד-פעמי). לא לשלוח בערוץ לא מאובטח:\n${result.activationLink}\n`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
