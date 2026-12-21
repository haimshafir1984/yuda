import express, { Router } from 'express';
import { z } from 'zod';
import { currentActorName } from '../auth/context';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { MAX_FILE_BYTES, fileDto, readFile, saveFile } from '../files/fileStore';
import { asyncHandler, idParam } from '../http';
import { answerCheckIn } from '../services/treatmentAutomation';
import * as documents from '../services/treatmentDocumentService';
import * as feedback from '../services/treatmentFeedbackService';
import * as intake from '../services/treatmentIntakeService';
import { snapshot, snapshotCsv } from '../services/treatmentSnapshotService';
import * as reports from '../services/therapistReportService';
import { activateWithSignedContract } from '../services/treatmentService';

/** העלאה: גוף הבקשה הוא הקובץ עצמו (application/octet-stream), והשם בפרמטר name */
export const rawFile = express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES });
export const fileName = (v: unknown) => (typeof v === 'string' ? v : '');

export const treatmentExtrasRouter = Router();
const r = treatmentExtrasRouter;

// ----- אינטייק -----
r.get('/treatment-intakes', asyncHandler(async (rq, res) => res.json({ meta: intake.intakeMeta, items: await intake.listIntakes({ memberId: Number(rq.query.memberId) || undefined, status: typeof rq.query.status === 'string' && rq.query.status ? rq.query.status : undefined }) })));
r.post('/treatment-intakes', asyncHandler(async (rq, res) => res.status(201).json(await intake.createIntake(intake.intakeSaveSchema.parse(rq.body)))));
r.get('/treatment-intakes/:id', asyncHandler(async (rq, res) => res.json({ meta: intake.intakeMeta, intake: await intake.getIntake(idParam(rq)) })));
r.put('/treatment-intakes/:id', asyncHandler(async (rq, res) => res.json(await intake.updateIntake(idParam(rq), intake.intakeSaveSchema.parse(rq.body)))));
r.post('/treatment-intakes/:id/status', asyncHandler(async (rq, res) => res.json(await intake.setIntakeStatus(idParam(rq), intake.intakeStatusSchema.parse(rq.body).status))));
r.post('/treatment-intakes/:id/waiver', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await intake.addWaiver(idParam(rq), rq.body, fileName(rq.query.name)))));

// ----- מסמכים להדפסה: הנתונים המשתנים בהסכמים ובטופס ויתור הסודיות -----
r.get('/treatments/:id/contract', asyncHandler(async (rq, res) => res.json(await documents.treatmentAgreement(idParam(rq)))));
r.get('/treatments/:id/extensions/:extensionId/contract', asyncHandler(async (rq, res) => res.json(await documents.extensionAgreement(idParam(rq), idParam(rq, 'extensionId')))));
r.get('/treatment-intakes/:id/waiver-document', asyncHandler(async (rq, res) => res.json(await documents.waiverForm(idParam(rq)))));

// ----- קבצים של כרטיס שפ"ח -----
const treatmentOrFail = async (id: number) => {
  const t = await prisma.psychologicalTreatment.findUnique({ where: { id } });
  if (!t) throw notFound('תהליך השפ"ח');
  return t;
};
r.get('/treatments/:id/files', asyncHandler(async (rq, res) => {
  await treatmentOrFail(idParam(rq));
  const rows = await prisma.fileAsset.findMany({ where: { OR: [{ treatmentId: idParam(rq) }, { intake: { treatmentId: idParam(rq) } }] }, orderBy: { id: 'asc' } });
  res.json(rows.map(fileDto));
}));
r.post('/treatments/:id/files', rawFile, asyncHandler(async (rq, res) => {
  await treatmentOrFail(idParam(rq));
  const category = z.enum(['SIGNED_CONTRACT', 'SOCIAL_REPORT']).safeParse(rq.query.category);
  if (!category.success) throw new AppError(400, 'VALIDATION', 'סוג קובץ לא תקין');
  res.status(201).json(await saveFile({ data: rq.body, name: fileName(rq.query.name), category: category.data, treatmentId: idParam(rq), uploadedBy: currentActorName() }));
}));
/** העלאת החוזה החתום מפעילה את הטיפול */
r.post('/treatments/:id/signed-contract', rawFile, asyncHandler(async (rq, res) => res.json(await activateWithSignedContract(idParam(rq), rq.body, fileName(rq.query.name)))));

r.get('/files/:id/download', asyncHandler(async (rq, res) => {
  // קובץ של ספק או של הוצאה יורד רק דרך הנתיבים שלהם, שבודקים את ההרשאה המתאימה
  const meta = await prisma.fileAsset.findUnique({ where: { id: idParam(rq) }, select: { vendorId: true, category: true } });
  if (meta && (meta.vendorId !== null || /^(VENDOR_|THERAPIST_|EXPENSE_|REGISTRATION_|ACTIVITY_)/.test(meta.category))) throw notFound('הקובץ');
  const f = await readFile(idParam(rq));
  res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  res.send(f.content);
}));

// ----- דוחות מטפלים -----
r.get('/therapist-reports', asyncHandler(async (_rq, res) => res.json(await reports.listRequests())));
r.post('/therapist-reports/send', asyncHandler(async (rq, res) => {
  const body = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) }).parse(rq.body);
  res.json(await reports.sendMonthlyRequests(body.year, body.month));
}));
r.put('/therapist-reports/smat-contact', asyncHandler(async (rq, res) => res.json(await reports.setSmatContact(reports.smatContactSchema.parse(rq.body)))));

// ----- משובי מטופל -----
r.get('/treatment-feedback-templates', asyncHandler(async (_rq, res) => res.json(await feedback.listTemplates())));
r.put('/treatment-feedback-templates/:kind', asyncHandler(async (rq, res) => res.json(await feedback.saveTemplate(String(rq.params.kind), feedback.templateSchema.parse(rq.body).questions))));
r.get('/treatments/:id/feedbacks', asyncHandler(async (rq, res) => res.json(await feedback.treatmentFeedbacks(idParam(rq)))));

// ----- שיחת חתך עם המטפל -----
r.get('/treatments/:id/check-in', asyncHandler(async (rq, res) => {
  const t = await treatmentOrFail(idParam(rq));
  const today = new Date().toLocaleDateString('en-CA');
  res.json({ date: t.checkInDate, due: t.track === 'PRIVATE' && ['ACTIVE', 'ACTIVE_EXTENSION'].includes(t.status) && !!t.checkInDate && t.checkInDate <= today });
}));
r.post('/treatments/:id/check-in', asyncHandler(async (rq, res) => {
  const body = z.object({ answer: z.enum(['WILL_CALL', 'NOT_NEEDED', 'SNOOZE']), days: z.number().int().min(1).max(365).optional() })
    .refine((b) => b.answer !== 'SNOOZE' || !!b.days, { message: 'יש להזין בעוד כמה ימים להזכיר', path: ['days'] }).parse(rq.body);
  await treatmentOrFail(idParam(rq));
  res.json(await answerCheckIn(idParam(rq), body.answer, body.days));
}));

// ----- דוח תמונת מצב חודשי -----
const period = (query: unknown) => z.object({ year: z.coerce.number().int().min(2000).max(2100), month: z.coerce.number().int().min(1).max(12) }).parse(query);
r.get('/treatment-snapshot', asyncHandler(async (rq, res) => { const p = period(rq.query); res.json(await snapshot(p.year, p.month)); }));
r.get('/treatment-snapshot/export', asyncHandler(async (rq, res) => {
  const p = period(rq.query);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="treatments-${p.year}-${String(p.month).padStart(2, '0')}.csv"` });
  res.send(await snapshotCsv(p.year, p.month));
}));
