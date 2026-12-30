import cors from 'cors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { accessLogger } from './auth/accessLog';
import { isReal, isTest, memberPhones } from './auth/config';
import { rateLimit, sameOrigin, securityHeaders } from './auth/hardening';
import { attachUser, requireAccess } from './auth/middleware';
import { errorHandler } from './http';
import { adminRouter, authRouter } from './routes/auth';
import { nedarimWebhookRouter } from './routes/nedarimWebhook';
import { meRouter } from './routes/me';
import { homeRouter } from './routes/home';
import { memberImportRouter } from './routes/memberImport';
import { membersRouter } from './routes/members';
import { publicRouter } from './routes/public';
import { siteAccess } from './auth/siteAccess';
import { contactStaffRouter, siteRouter } from './routes/site';
import { reportsRouter } from './routes/reports';
import { shabbatRouter } from './routes/shabbat';
import { programsRouter } from './routes/programs';
import { socialRouter } from './routes/social';
import { stageARouter } from './routes/stageA';
import { intakeRouter } from './routes/intake';
import { careRouter } from './routes/care';
import { familyRouter } from './routes/family';
import { financeRouter } from './routes/finance';
import { formsRouter } from './routes/forms';
import { messagesRouter } from './routes/messages';
import { removedRouter } from './routes/removed';
import { treatmentExtrasRouter } from './routes/treatmentExtras';
import { treatmentsRouter } from './routes/treatments';
import { vendorsRouter } from './routes/vendors';
import { workshopExtrasRouter } from './routes/workshopExtras';
import { workshopsRouter } from './routes/workshops';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // מאחורי פרוקסי (למשל Dokploy) כתובת הלקוח מגיעה בכותרת. מגדירים רק כשבאמת יש פרוקסי
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use(securityHeaders);
  if (!isReal()) app.use(cors()); // במצב אמיתי הלקוח והשרת באותו מקור בלבד
  app.use('/api', accessLogger);
  app.use('/api', sameOrigin);
  // עדכוני סליקה מנדרים פלוס: הגוף הגולמי נדרש לאימות החתימה, ולכן לפני פרסר ה-JSON. לא עובר הזדהות משתמשים, החתימה היא ההוכחה
  app.use('/api/webhooks/nedarim', rateLimit('nedarim', 120), nedarimWebhookRouter);
  const jsonBody = express.json({ limit: '1mb' });
  // ייבוא חברים מקבל קובץ גדול יותר, והפרסר שלו פועל בנתיב עצמו, אחרי הזדהות והרשאה
  app.use((req, res, next) => (req.path.startsWith('/api/members/import') ? next() : jsonBody(req, res, next)));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  // זיהוי המשתמש לכל בקשה. הנתיבים הציבוריים (כניסה, דף החבר, רישום ציבורי) לפני אכיפת ההרשאות
  app.use('/api', attachUser);
  app.use('/api/auth', authRouter);
  // דף "האירועים שלי" משתמש בקוד הדגמה קבוע, ולכן סגור במצב אמיתי עד שיהיה שולח קודים.
  // במצב בדיקות הוא פתוח רק לטלפונים ב-MEMBER_PHONES
  const memberPageOpen = () => !isReal() || (isTest() && memberPhones().length > 0);
  app.use('/api/me', rateLimit('me', 60), (_req, res, next) => (memberPageOpen() ? next() : res.status(503).json({ error: { code: 'NOT_AVAILABLE', message: 'הדף עדיין לא זמין' } })), meRouter);
  app.use('/api/public', rateLimit('public', 60), publicRouter);
  // כל הגולשים באתר מגיעים מכתובת אחת (השרת של האתר), ולכן המגבלה כאן גבוהה. ההגבלה לכל גולש היא באתר
  // יומן בקשות מהאתר ללוגים של השרת: שיטה, נתיב (בלי פרמטרים ובלי תוכן), תוצאה וזמן. אין בו מפתחות או מידע אישי
  app.use('/api/site/v1', (req, res, next) => {
    const t = Date.now();
    const where = `${req.baseUrl}${req.path}`;
    res.on('finish', () => console.log(`[site-api] ${new Date().toISOString()} ${req.method} ${where} -> ${res.statusCode} ${Date.now() - t}ms`));
    next();
  });
  app.use('/api/site/v1', rateLimit('site', 600), siteAccess, siteRouter, (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'הנתיב לא נמצא' } }));
  app.use('/api', requireAccess);
  app.use('/api', adminRouter);
  app.use('/api', removedRouter);
  app.use('/api', contactStaffRouter);
  app.use('/api', homeRouter);
  app.use('/api', careRouter);
  app.use('/api', formsRouter);
  app.use('/api', familyRouter);
  app.use('/api', workshopExtrasRouter);
  app.use('/api', treatmentExtrasRouter);
  app.use('/api', vendorsRouter);
  app.use('/api', financeRouter);
  app.use('/api', intakeRouter);
  app.use('/api', memberImportRouter); // לפני membersRouter: /members/import לא נתפס כ-/members/:id
  app.use('/api', stageARouter); // לפני membersRouter: /members/reports/inactive לא נתפס כ-/members/:id
  app.use('/api/members', membersRouter);
  app.use('/api', workshopsRouter);
  app.use('/api', treatmentsRouter);
  app.use('/api', reportsRouter);
  app.use('/api', shabbatRouter);
  app.use('/api', programsRouter);
  app.use('/api', socialRouter);
  app.use('/api', messagesRouter);
  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'הנתיב לא נמצא' } }));

  // הגשת הלקוח הבנוי (npm start) מאותו שרת
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
