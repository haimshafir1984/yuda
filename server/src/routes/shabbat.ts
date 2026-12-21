import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as shabbat from '../services/shabbatService';

export const shabbatRouter = Router();
const r = shabbatRouter;

r.get('/shabbat-meals/meta', asyncHandler(async (_rq, res) => res.json(await shabbat.mealMeta())));
r.put('/shabbat-meals/meta', asyncHandler(async (rq, res) => res.json(await shabbat.saveDefaultText(shabbat.defaultTextSchema.parse(rq.body)))));
r.get('/shabbat-meals/invitations/:id/message', asyncHandler(async (rq, res) => res.json(await shabbat.invitationMessage(idParam(rq)))));
r.get('/shabbat-meals', asyncHandler(async (_rq, res) => res.json(await shabbat.listMeals())));
r.post('/shabbat-meals', asyncHandler(async (rq, res) => res.status(201).json(await shabbat.createMeal(shabbat.mealCreateSchema.parse(rq.body)))));
r.get('/shabbat-meals/:id', asyncHandler(async (rq, res) => res.json(await shabbat.mealDetail(idParam(rq)))));
r.put('/shabbat-meals/:id', asyncHandler(async (rq, res) => res.json(await shabbat.updateMeal(idParam(rq), shabbat.mealUpdateSchema.parse(rq.body)))));
r.post('/shabbat-meals/:id/cancel', asyncHandler(async (rq, res) => res.json(await shabbat.cancelMeal(idParam(rq)))));
r.get('/shabbat-meals/:id/candidates', asyncHandler(async (rq, res) => res.json(await shabbat.candidates(idParam(rq)))));
r.post('/shabbat-meals/:id/invitations', asyncHandler(async (rq, res) => res.json(await shabbat.inviteMembers(idParam(rq), shabbat.invitationsSchema.parse(rq.body).memberIds))));
r.put('/shabbat-meals/:id/attendance', asyncHandler(async (rq, res) => res.json(await shabbat.markAttendance(idParam(rq), shabbat.attendanceSchema.parse(rq.body).attendedMemberIds))));
r.get('/members/:id/shabbat', asyncHandler(async (rq, res) => res.json(await shabbat.memberShabbat(idParam(rq)))));
