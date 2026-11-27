import { Router } from 'express';
import { careMeta } from '../care/careMeta';
import * as care from '../care/careService';
import { asyncHandler, idParam } from '../http';

/** תכנית אישית וייעוץ קצר (אזור סוציאלי) */
export const careRouter = Router();
const r = careRouter;
const q = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

r.get('/care-meta', asyncHandler(async (_rq, res) => res.json({ ...careMeta, quota: await care.quota() })));
r.put('/care-meta/quota', asyncHandler(async (rq, res) => res.json(await care.setQuota(care.quotaSchema.parse(rq.body).limit))));

r.get('/plans', asyncHandler(async (rq, res) => res.json(await care.listPlans({ status: q(rq.query.status), socialWorker: q(rq.query.socialWorker) }))));
r.post('/plans', asyncHandler(async (rq, res) => res.status(201).json(await care.createPlan(care.planCreateSchema.parse(rq.body)))));
r.get('/plans/:id', asyncHandler(async (rq, res) => res.json(await care.getPlan(idParam(rq)))));
r.put('/plans/:id', asyncHandler(async (rq, res) => res.json(await care.updatePlan(idParam(rq), care.planUpdateSchema.parse(rq.body)))));
r.post('/plans/:id/start', asyncHandler(async (rq, res) => res.json(await care.startPlan(idParam(rq)))));
r.post('/plans/:id/finish', asyncHandler(async (rq, res) => res.json(await care.finishPlan(idParam(rq), care.planFinishSchema.parse(rq.body)))));
r.post('/plans/:id/discard', asyncHandler(async (rq, res) => res.json(await care.setDiscarded(idParam(rq), true))));
r.post('/plans/:id/restore', asyncHandler(async (rq, res) => res.json(await care.setDiscarded(idParam(rq), false))));
r.post('/plans/:id/entries', asyncHandler(async (rq, res) => res.status(201).json(await care.addPlanEntry(idParam(rq), care.entrySchema.parse(rq.body)))));

r.get('/consultations', asyncHandler(async (rq, res) => res.json(await care.listConsultations({ status: q(rq.query.status), socialWorker: q(rq.query.socialWorker) }))));
r.post('/consultations', asyncHandler(async (rq, res) => res.status(201).json(await care.createConsultation(care.consultationCreateSchema.parse(rq.body)))));
r.get('/consultations/:id', asyncHandler(async (rq, res) => res.json(await care.getConsultation(idParam(rq)))));
r.post('/consultations/:id/entries', asyncHandler(async (rq, res) => res.status(201).json(await care.addConsultationEntry(idParam(rq), care.entrySchema.parse(rq.body)))));
r.post('/consultations/:id/referrals', asyncHandler(async (rq, res) => res.status(201).json(await care.addConsultationReferral(idParam(rq), care.referralSchema.parse(rq.body)))));
r.post('/consultations/:id/finish', asyncHandler(async (rq, res) => res.json(await care.finishConsultation(idParam(rq), care.consultationFinishSchema.parse(rq.body)))));

r.put('/care-referrals/:id', asyncHandler(async (rq, res) => res.json(await care.updateReferral(idParam(rq), care.referralStatusSchema.parse(rq.body).status))));

r.get('/members/:id/care', asyncHandler(async (rq, res) => res.json(await care.memberCare(idParam(rq)))));
