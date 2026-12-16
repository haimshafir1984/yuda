import { RequestHandler, Router } from 'express';
import { AppError } from '../errors';
import { asyncHandler, idParam } from '../http';
import * as questions from '../services/requestQuestionService';
import * as req from '../services/serviceRequestService';
import * as sw from '../services/socialWorkService';
import { STAFF_ROLES, assignableNames } from '../auth/users';
import { SOCIAL_WORKERS } from '../services/treatmentService';
import {
  assignSchema, contactSchema, decisionSchema, linkTreatmentSchema,
  requestCreateSchema, requestNoteSchema, requestStatusSchema, requestUpdateSchema,
} from '../socialValidation';

export const socialRouter = Router();
const r = socialRouter;
const q = (v: unknown) => (typeof v === 'string' ? v : undefined);

// מבנה "ליווי עו"ס" הקודם הוסר מהאפיון. הנתונים נשמרים ונגישים לקריאה בלבד (ארכיון)
const archived: RequestHandler = (_rq, _res, next) => next(new AppError(410, 'ARCHIVED', 'ליווי עו"ס במבנה הקודם נמצא בארכיון לקריאה בלבד. יש לפתוח תכנית אישית או ייעוץ קצר'));
r.post(/^\/social-work\//, archived);
r.put(/^\/social-work\//, archived);
r.delete(/^\/social-work\//, archived);

r.get('/service-meta', asyncHandler(async (_req, res) => {
  const names = await assignableNames(STAFF_ROLES);
  const mediators = await assignableNames(['MEDIATOR']);
  const staff = names.length ? names : SOCIAL_WORKERS;
  // בלי משתמש בתפקיד מגשר (מסד ישן): כל הצוות, כדי שאפשר יהיה לפתוח כרטיס
  res.json({ staff, mediators: mediators.length ? mediators : staff });
}));

// ----- פניות -----
r.get('/service-requests', asyncHandler(async (rq, res) => {
  const x = rq.query;
  res.json(await req.listRequests({ q: q(x.q), status: q(x.status), type: q(x.type), assignee: q(x.assignee), from: q(x.from), to: q(x.to), sort: q(x.sort), order: q(x.order) }));
}));
r.get('/request-questions', asyncHandler(async (_rq, res) => res.json(await questions.listRequestQuestions())));
r.post('/request-questions', asyncHandler(async (rq, res) => res.status(201).json(await questions.addRequestQuestion(questions.requestQuestionSchema.parse(rq.body)))));
r.put('/request-questions/:id', asyncHandler(async (rq, res) => res.json(await questions.updateRequestQuestion(idParam(rq), questions.requestQuestionSchema.parse(rq.body)))));
r.delete('/request-questions/:id', asyncHandler(async (rq, res) => {
  await questions.removeRequestQuestion(idParam(rq));
  res.status(204).end();
}));
r.post('/service-requests', asyncHandler(async (rq, res) => res.status(201).json(await req.createRequest(requestCreateSchema.parse(rq.body)))));
r.get('/service-requests/:id', asyncHandler(async (rq, res) => res.json(await req.getRequest(idParam(rq)))));
r.put('/service-requests/:id', asyncHandler(async (rq, res) => res.json(await req.updateRequest(idParam(rq), requestUpdateSchema.parse(rq.body)))));
r.get('/service-requests/:id/events', asyncHandler(async (rq, res) => res.json(await req.listRequestEvents(idParam(rq)))));
r.get('/service-requests/:id/related', asyncHandler(async (rq, res) => res.json(await req.getRelated(idParam(rq)))));
r.post('/service-requests/:id/assign', asyncHandler(async (rq, res) => res.json(await req.assignRequest(idParam(rq), assignSchema.parse(rq.body)))));
r.post('/service-requests/:id/status', asyncHandler(async (rq, res) => res.json(await req.changeRequestStatus(idParam(rq), requestStatusSchema.parse(rq.body)))));
r.post('/service-requests/:id/notes', asyncHandler(async (rq, res) => res.status(201).json(await req.addRequestNote(idParam(rq), requestNoteSchema.parse(rq.body)))));
r.post('/service-requests/:id/contacts', asyncHandler(async (rq, res) => res.status(201).json(await req.addContact(idParam(rq), contactSchema.parse(rq.body)))));
r.post('/service-requests/:id/decision', asyncHandler(async (rq, res) => res.json(await req.setDecision(idParam(rq), decisionSchema.parse(rq.body)))));
r.post('/service-requests/:id/link-treatment', asyncHandler(async (rq, res) => res.json(await req.linkTreatment(idParam(rq), linkTreatmentSchema.parse(rq.body).treatmentId))));

// ----- ליווי עו"ס -----
r.get('/social-work/processes', asyncHandler(async (rq, res) => {
  const x = rq.query;
  res.json(await sw.listProcesses({ q: q(x.q), status: q(x.status), kind: q(x.kind), worker: q(x.worker), sort: q(x.sort), order: q(x.order) }));
}));
r.get('/social-work/processes/:id', asyncHandler(async (rq, res) => res.json(await sw.getProcess(idParam(rq)))));
r.get('/social-work/processes/:id/events', asyncHandler(async (rq, res) => res.json(await sw.listEvents(idParam(rq)))));
r.get('/social-work/processes/:id/related', asyncHandler(async (rq, res) => res.json(await sw.getRelated(idParam(rq)))));

r.get('/social-work/processes/:id/meetings', asyncHandler(async (rq, res) => res.json(await sw.listMeetings(idParam(rq)))));
r.get('/social-work/processes/:id/interventions', asyncHandler(async (rq, res) => res.json(await sw.listInterventions(idParam(rq)))));
r.get('/social-work/processes/:id/reports', asyncHandler(async (rq, res) => res.json(await sw.listReports(idParam(rq)))));

// ----- שילוב בכרטיס חבר ובכרטיס שפ"ח -----
r.get('/members/:id/service-requests', asyncHandler(async (rq, res) => res.json(await req.memberRequests(idParam(rq)))));
r.get('/members/:id/social-work', asyncHandler(async (rq, res) => res.json(await sw.memberProcesses(idParam(rq)))));
r.get('/treatments/:id/links', asyncHandler(async (rq, res) => res.json(await sw.treatmentLinks(idParam(rq)))));
