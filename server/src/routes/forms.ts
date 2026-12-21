import { Router } from 'express';
import * as forms from '../forms/formsService';
import { asyncHandler, idParam } from '../http';
import * as partners from '../services/partnershipService';

export const formsRouter = Router();
const r = formsRouter;
const q = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

// ----- שאלונים ומשובים -----
r.get('/forms-meta', asyncHandler(async (_rq, res) => res.json({ ...forms.formsMeta, workshops: await forms.workshopOptions(), programs: await forms.programOptions() })));
r.get('/forms', asyncHandler(async (rq, res) => res.json(await forms.listForms({ kind: q(rq.query.kind), status: q(rq.query.status), workshopId: Number(rq.query.workshopId) || undefined }))));
r.post('/forms', asyncHandler(async (rq, res) => res.status(201).json(await forms.createForm(forms.formSchema.parse(rq.body)))));
r.get('/forms/:id', asyncHandler(async (rq, res) => res.json(await forms.getForm(idParam(rq)))));
r.put('/forms/:id', asyncHandler(async (rq, res) => res.json(await forms.updateForm(idParam(rq), forms.formSchema.parse(rq.body)))));
r.post('/forms/:id/distribute', asyncHandler(async (rq, res) => res.json(await forms.distribute(idParam(rq)))));
r.post('/forms/:id/send', asyncHandler(async (rq, res) => res.json(await forms.sendForm(idParam(rq), forms.sendSchema.parse(rq.body)))));
r.post('/forms/:id/close', asyncHandler(async (rq, res) => res.json(await forms.close(idParam(rq)))));
r.put('/forms/:id/link', asyncHandler(async (rq, res) => res.json(await forms.link(idParam(rq), forms.linkSchema.parse(rq.body)))));
r.post('/forms/:id/copy', asyncHandler(async (rq, res) => res.status(201).json(await forms.copy(idParam(rq), forms.copySchema.parse(rq.body)))));
r.get('/forms/:id/results', asyncHandler(async (rq, res) => res.json(await forms.results(idParam(rq)))));

r.get('/bank-questions', asyncHandler(async (_rq, res) => res.json(await forms.listBank())));
r.post('/bank-questions', asyncHandler(async (rq, res) => res.status(201).json(await forms.createBankQuestion(forms.bankQuestionSchema.parse(rq.body)))));
r.delete('/bank-questions/:id', asyncHandler(async (rq, res) => res.json(await forms.deleteBankQuestion(idParam(rq)))));
r.get('/bank-questions/:id/compare', asyncHandler(async (rq, res) => res.json(await forms.compareBankQuestion(idParam(rq), q(rq.query.formIds)?.split(',').map(Number).filter(Boolean)))));

// ----- אזור סוציאלי: שת"פים ואירועים סוציאליים -----
r.get('/partnerships', asyncHandler(async (_rq, res) => res.json({ methods: partners.PARTNERSHIP_METHODS, items: await partners.listPartnerships() })));
r.post('/partnerships', asyncHandler(async (rq, res) => res.status(201).json(await partners.createPartnership(partners.partnershipSchema.parse(rq.body)))));
r.put('/partnerships/:id', asyncHandler(async (rq, res) => res.json(await partners.updatePartnership(idParam(rq), partners.partnershipSchema.parse(rq.body)))));
r.get('/social-events', asyncHandler(async (_rq, res) => res.json(await partners.socialEvents())));
