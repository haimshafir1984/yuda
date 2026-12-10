import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as sch from '../services/scholarshipService';
import * as series from '../services/seriesService';

export const programsRouter = Router();
const r = programsRouter;

r.get('/series-programs', asyncHandler(async (_rq, res) => res.json(await series.listSeries())));
r.post('/series-programs', asyncHandler(async (rq, res) => res.status(201).json(await series.createSeries(series.seriesCreateSchema.parse(rq.body)))));
r.get('/series-programs/:id', asyncHandler(async (rq, res) => res.json(await series.seriesDetail(idParam(rq)))));
r.put('/series-programs/:id', asyncHandler(async (rq, res) => res.json(await series.updateSeries(idParam(rq), series.seriesUpdateSchema.parse(rq.body)))));

/** תכנית המלגות לסטודנטים */
r.get('/scholarships', asyncHandler(async (_rq, res) => res.json(await sch.main())));
r.put('/scholarships/settings', asyncHandler(async (rq, res) => res.json(await sch.updateSettings(sch.settingsSchema.parse(rq.body)))));
r.get('/scholarships/lecturer-options', asyncHandler(async (_rq, res) => res.json(await sch.lecturerOptions())));
r.get('/scholarships/report', asyncHandler(async (rq, res) => res.json(await sch.monthlyReport(sch.reportSchema.parse(rq.query).month))));
r.post('/scholarships/cycles', asyncHandler(async (rq, res) => res.status(201).json(await sch.createCycle(sch.cycleCreateSchema.parse(rq.body)))));
r.get('/scholarships/cycles/:id', asyncHandler(async (rq, res) => res.json(await sch.cycleDetail(idParam(rq)))));
r.put('/scholarships/cycles/:id', asyncHandler(async (rq, res) => res.json(await sch.updateCycle(idParam(rq), sch.cycleUpdateSchema.parse(rq.body)))));
r.get('/scholarships/cycles/:id/session-suggestions', asyncHandler(async (rq, res) => res.json(await sch.sessionSuggestions(idParam(rq)))));
r.post('/scholarships/cycles/:id/lecturers', asyncHandler(async (rq, res) => res.json(await sch.addLecturer(idParam(rq), sch.lecturerSchema.parse(rq.body)))));
r.put('/scholarships/lecturers/:id', asyncHandler(async (rq, res) => res.json(await sch.updateLecturer(idParam(rq), sch.lecturerUpdateSchema.parse(rq.body)))));
r.post('/scholarships/cycles/:id/sessions', asyncHandler(async (rq, res) => res.json(await sch.addSessions(idParam(rq), sch.sessionsSchema.parse(rq.body)))));
r.put('/scholarships/sessions/:id', asyncHandler(async (rq, res) => res.json(await sch.updateSession(idParam(rq), sch.sessionUpdateSchema.parse(rq.body)))));
r.delete('/scholarships/sessions/:id', asyncHandler(async (rq, res) => res.json(await sch.deleteSession(idParam(rq)))));
r.put('/scholarships/sessions/:id/attendance', asyncHandler(async (rq, res) => res.json(await sch.markAttendance(idParam(rq), sch.attendanceSchema.parse(rq.body)))));
r.post('/scholarships/cycles/:id/send-reminders', asyncHandler(async (rq, res) => res.json(await sch.sendReminders(idParam(rq)))));
r.post('/scholarships/cycles/:id/candidates', asyncHandler(async (rq, res) => res.status(201).json(await sch.addCandidate(idParam(rq), sch.candidateSchema.parse(rq.body)))));
r.put('/scholarships/candidates/:id', asyncHandler(async (rq, res) => res.json(await sch.updateCandidate(idParam(rq), sch.candidateUpdateSchema.parse(rq.body)))));
r.post('/scholarships/candidates/:id/accept', asyncHandler(async (rq, res) => res.json(await sch.acceptCandidate(idParam(rq), sch.acceptSchema.parse(rq.body)))));
r.post('/scholarships/candidates/:id/reject', asyncHandler(async (rq, res) => res.json(await sch.rejectCandidate(idParam(rq), sch.rejectSchema.parse(rq.body)))));
r.put('/scholarships/participants/:id', asyncHandler(async (rq, res) => res.json(await sch.updateParticipant(idParam(rq), sch.participantUpdateSchema.parse(rq.body)))));
r.post('/scholarships/cycles/:id/tasks', asyncHandler(async (rq, res) => res.json(await sch.addTask(idParam(rq), sch.taskSchema.parse(rq.body)))));
r.put('/scholarships/tasks/:id/submissions', asyncHandler(async (rq, res) => res.json(await sch.setSubmissions(idParam(rq), sch.submissionsSchema.parse(rq.body).participantIds))));
r.get('/members/:id/scholarships', asyncHandler(async (rq, res) => res.json(await sch.memberScholarships(idParam(rq)))));
