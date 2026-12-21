import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as bureaucracy from '../services/bureaucracyService';
import * as family from '../services/familyService';

export const familyRouter = Router();
const r = familyRouter;

// ----- אזור קשר משפחתי (הרשאת "קשר משפחתי") -----
r.get('/family', asyncHandler(async (rq, res) => res.json(await family.overview(Number(rq.query.outreachFor) || undefined))));
r.get('/family-finance', asyncHandler(async (_rq, res) => res.json(await family.finance())));
r.get('/family/plans', asyncHandler(async (_rq, res) => res.json(await family.plans())));
r.put('/family/members/:id', asyncHandler(async (rq, res) => res.json(await family.setSuitable(idParam(rq), family.suitableSchema.parse(rq.body).suitable))));
r.put('/family/events/:id/outreach', asyncHandler(async (rq, res) => res.json(await family.setOutreach(idParam(rq), family.outreachSchema.parse(rq.body)))));
r.get('/members/:id/family', asyncHandler(async (rq, res) => res.json(await family.memberFamily(idParam(rq)))));

// ----- בכרטיס פעילות (הרשאת "סדנאות ואירועים") -----
r.get('/workshops/:id/family', asyncHandler(async (rq, res) => res.json(await family.workshopFamily(idParam(rq)))));
r.put('/workshops/:id/family', asyncHandler(async (rq, res) => res.json(await family.setFamilySettings(idParam(rq), family.settingsSchema.parse(rq.body)))));
r.post('/workshops/:id/import-evening-attendees', asyncHandler(async (rq, res) => res.json(await family.importEveningAttendees(idParam(rq)))));
r.post('/workshops/:id/parents', asyncHandler(async (rq, res) => res.status(201).json(await family.addParent(idParam(rq), family.parentSchema.parse(rq.body)))));
r.delete('/workshops/:id/parents/:participantId', asyncHandler(async (rq, res) => res.json(await family.removeParent(idParam(rq), idParam(rq, 'participantId')))));
r.post('/registrations/:id/approve', asyncHandler(async (rq, res) => res.json(await family.approve(idParam(rq)))));
r.post('/registrations/:id/reject', asyncHandler(async (rq, res) => res.json(await family.reject(idParam(rq)))));
r.put('/registrations/:id/guests', asyncHandler(async (rq, res) => res.json(await family.setGuests(idParam(rq), family.guestsSchema.parse(rq.body)))));
r.put('/sessions/:id/guest-attendance', asyncHandler(async (rq, res) => res.json(await family.setGuestAttendance(idParam(rq), family.guestAttendanceSchema.parse(rq.body)))));

// ----- הפנינג בירוקרטיה (אזור סוציאלי) -----
r.get('/bureaucracy', asyncHandler(async (_rq, res) => res.json(await bureaucracy.board())));
r.put('/bureaucracy/threshold', asyncHandler(async (rq, res) => res.json(await bureaucracy.setThreshold(bureaucracy.thresholdSchema.parse(rq.body).threshold))));
r.post('/bureaucracy/:id/outcome', asyncHandler(async (rq, res) => res.json(await bureaucracy.setOutcome(idParam(rq), bureaucracy.outcomeSchema.parse(rq.body)))));
