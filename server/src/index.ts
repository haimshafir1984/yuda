import { authMode, configErrors } from './auth/config';
import { ensureUsersOnStartup } from './auth/users';
import { createApp } from './app';
import { ensureTherapistVendors } from './services/therapistVendors';
import { ensureFinanceDefaults } from './services/financeDefaults';
import { ensureDefaultTemplates } from './messaging/templates';
import { setupMail } from './messaging/mailProvider';
import { setupSms } from './messaging/smsProvider';
import { startScheduler } from './messaging/scheduler';
import './messaging/workshopMessages';

const port = Number(process.env.SERVER_PORT ?? 3001);
// האזנה מקומית בלבד כברירת מחדל (מידע טיפולי רגיש). סביבת Render מגדירה RENDER ולכן מאזינה לכל הממשקים.
const host = process.env.HOST ?? (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');

async function main() {
  const problems = configErrors();
  if (problems.length) {
    for (const problem of problems) console.error(`Configuration error: ${problem}`);
    process.exit(1);
  }
  console.log(`Auth mode: ${authMode()}${authMode() === 'demo' ? ' (no passwords, demo data only)' : authMode() === 'test' ? ' (listed emails only, testing)' : ''}`);
  // מסד חדש בלי משתמשים: יוצרים את משתמשי ההדגמה, כדי שתמיד אפשר להיכנס
  await ensureUsersOnStartup().catch(() => undefined);
  await ensureDefaultTemplates().catch(() => undefined);
  // מטפלים שנוצרו לפני אזור הספקים מקבלים כרטיס ספק
  await ensureTherapistVendors().catch((e) => console.error('Linking therapists to vendor cards failed:', e instanceof Error ? e.message : e));
  await ensureFinanceDefaults().catch((e) => console.error('Loading finance defaults failed:', e instanceof Error ? e.message : e));
  setupMail();
  setupSms();
  createApp().listen(port, host, () => {
    console.log(`CRM server listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    startScheduler();
  });
}
void main();
