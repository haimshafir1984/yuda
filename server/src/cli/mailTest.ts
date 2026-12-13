/**
 * בדיקת חיבור המייל: שולח הודעת בדיקה אחת לכתובת שניתנה. לא נוגע במסד הנתונים.
 * שימוש: npm run mail:test -w server -- <address>
 * ההגדרות ממשתני סביבה, או מקובץ server/.env.local (לא ב-Git).
 */
import { mailConfig, mailMessage, smtpTransport } from '../messaging/mailProvider';

try {
  process.loadEnvFile('.env.local');
} catch {
  /* אין קובץ: משתמשים במשתני הסביבה */
}

async function main() {
  const to = process.argv[2];
  const config = mailConfig();
  if (!to) throw new Error('חסרה כתובת. שימוש: npm run mail:test -w server -- <address>');
  if (!config) throw new Error('חסרים SMTP_USER ו-SMTP_PASS');
  await smtpTransport(config).sendMail(mailMessage(config, to, 'בדיקת חיבור מייל', `זו הודעת בדיקה מהמערכת.\nאם היא הגיעה, החיבור עובד.`));
  console.log(`נשלח אל ${to} דרך ${config.host}`);
}

main().catch((e) => {
  console.error(`השליחה נכשלה: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
