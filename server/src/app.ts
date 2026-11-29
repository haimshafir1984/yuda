import cors from 'cors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { attachUser, requireAccess } from './auth/middleware';
import { errorHandler } from './http';
import { authRouter } from './routes/auth';
import { meRouter } from './routes/me';
import { membersRouter } from './routes/members';
import { publicRouter } from './routes/public';
import { socialRouter } from './routes/social';
import { stageARouter } from './routes/stageA';
import { intakeRouter } from './routes/intake';
import { careRouter } from './routes/care';
import { familyRouter } from './routes/family';
import { formsRouter } from './routes/forms';
import { messagesRouter } from './routes/messages';
import { treatmentExtrasRouter } from './routes/treatmentExtras';
import { treatmentsRouter } from './routes/treatments';
import { workshopExtrasRouter } from './routes/workshopExtras';
import { workshopsRouter } from './routes/workshops';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  // זיהוי המשתמש לכל בקשה. הנתיבים הציבוריים (כניסה, דף החבר, רישום ציבורי) לפני אכיפת ההרשאות
  app.use('/api', attachUser);
  app.use('/api/auth', authRouter);
  app.use('/api/me', meRouter);
  app.use('/api/public', publicRouter);
  app.use('/api', requireAccess);
  app.use('/api', careRouter);
  app.use('/api', formsRouter);
  app.use('/api', familyRouter);
  app.use('/api', workshopExtrasRouter);
  app.use('/api', treatmentExtrasRouter);
  app.use('/api', intakeRouter);
  app.use('/api', stageARouter); // לפני membersRouter: /members/reports/inactive לא נתפס כ-/members/:id
  app.use('/api/members', membersRouter);
  app.use('/api', workshopsRouter);
  app.use('/api', treatmentsRouter);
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
