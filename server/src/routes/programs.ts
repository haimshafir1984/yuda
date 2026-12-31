import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as mutual from '../services/mutualService';
import * as sch from '../services/scholarshipService';
import * as series from '../services/seriesService';
import * as staff from '../services/staffService';
import * as study from '../services/studyService';
import * as mutualQ from '../services/mutualQuestions';
import * as studyLinks from '../services/studyAttendanceLinks';
import * as seriesQ from '../services/studySeriesQuestions';
import * as points from '../services/studyPointsService';
import * as clubAdmin from '../services/studyClubAdmin';
import * as vouchers from '../services/studyVoucherService';
import { grantTable } from '../services/studyGrant';
import * as seriesImages from '../services/seriesImages';
import { fileName, rawFile } from './treatmentExtras';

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
r.get('/scholarships/cycles/:id/questions', asyncHandler(async (rq, res) => res.json(await sch.listQuestions(idParam(rq)))));
r.post('/scholarships/cycles/:id/questions', asyncHandler(async (rq, res) => res.status(201).json(await sch.addQuestion(idParam(rq), sch.questionSchema.parse(rq.body)))));
r.put('/scholarships/cycles/:id/questions-order', asyncHandler(async (rq, res) => res.json(await sch.reorderQuestions(idParam(rq), sch.reorderSchema.parse(rq.body).ids))));
r.put('/scholarships/questions/:id', asyncHandler(async (rq, res) => res.json(await sch.updateQuestion(idParam(rq), sch.questionSchema.parse(rq.body)))));
r.delete('/scholarships/questions/:id', asyncHandler(async (rq, res) => res.json(await sch.deleteQuestion(idParam(rq)))));
r.post('/scholarships/cycles/:id/candidates', asyncHandler(async (rq, res) => res.status(201).json(await sch.addCandidate(idParam(rq), sch.candidateSchema.parse(rq.body)))));
r.put('/scholarships/candidates/:id', asyncHandler(async (rq, res) => res.json(await sch.updateCandidate(idParam(rq), sch.candidateUpdateSchema.parse(rq.body)))));
r.post('/scholarships/candidates/:id/accept', asyncHandler(async (rq, res) => res.json(await sch.acceptCandidate(idParam(rq), sch.acceptSchema.parse(rq.body)))));
r.post('/scholarships/candidates/:id/reject', asyncHandler(async (rq, res) => res.json(await sch.rejectCandidate(idParam(rq), sch.rejectSchema.parse(rq.body)))));
r.put('/scholarships/participants/:id', asyncHandler(async (rq, res) => res.json(await sch.updateParticipant(idParam(rq), sch.participantUpdateSchema.parse(rq.body)))));
r.post('/scholarships/cycles/:id/tasks', asyncHandler(async (rq, res) => res.json(await sch.addTask(idParam(rq), sch.taskSchema.parse(rq.body)))));
r.put('/scholarships/tasks/:id/submissions', asyncHandler(async (rq, res) => res.json(await sch.setSubmissions(idParam(rq), sch.submissionsSchema.parse(rq.body).participantIds))));
r.get('/members/:id/scholarships', asyncHandler(async (rq, res) => res.json(await sch.memberScholarships(idParam(rq)))));

/** אלו לאלו: תכנית גג ומחזורים שנתיים */
r.get('/mutual', asyncHandler(async (_rq, res) => res.json(await mutual.main())));
r.post('/mutual/cycles', asyncHandler(async (rq, res) => res.status(201).json(await mutual.createCycle(mutual.cycleCreateSchema.parse(rq.body)))));
r.get('/mutual/cycles/:id', asyncHandler(async (rq, res) => res.json(await mutual.cycleDetail(idParam(rq)))));
r.put('/mutual/cycles/:id', asyncHandler(async (rq, res) => res.json(await mutual.updateCycle(idParam(rq), mutual.cycleUpdateSchema.parse(rq.body)))));
r.post('/mutual/cycles/:id/sessions', asyncHandler(async (rq, res) => res.json(await mutual.addSessions(idParam(rq), mutual.sessionsSchema.parse(rq.body)))));
r.put('/mutual/sessions/:id', asyncHandler(async (rq, res) => res.json(await mutual.updateSession(idParam(rq), mutual.sessionUpdateSchema.parse(rq.body)))));
r.delete('/mutual/sessions/:id', asyncHandler(async (rq, res) => res.json(await mutual.deleteSession(idParam(rq)))));
r.put('/mutual/sessions/:id/attendance', asyncHandler(async (rq, res) => res.json(await mutual.markAttendance(idParam(rq), mutual.attendanceSchema.parse(rq.body)))));
r.post('/mutual/cycles/:id/candidates', asyncHandler(async (rq, res) => res.status(201).json(await mutual.addCandidate(idParam(rq), mutual.candidateSchema.parse(rq.body)))));
r.get('/mutual/cycles/:id/questions', asyncHandler(async (rq, res) => res.json(await mutualQ.listQuestions(idParam(rq)))));
r.post('/mutual/cycles/:id/questions', asyncHandler(async (rq, res) => res.status(201).json(await mutualQ.addQuestion(idParam(rq), mutualQ.questionSchema.parse(rq.body)))));
r.put('/mutual/cycles/:id/questions-order', asyncHandler(async (rq, res) => res.json(await mutualQ.reorderQuestions(idParam(rq), mutualQ.reorderSchema.parse(rq.body).ids))));
r.put('/mutual/questions/:id', asyncHandler(async (rq, res) => res.json(await mutualQ.updateQuestion(idParam(rq), mutualQ.questionSchema.parse(rq.body)))));
r.delete('/mutual/questions/:id', asyncHandler(async (rq, res) => res.json(await mutualQ.deleteQuestion(idParam(rq)))));
r.post('/mutual/candidates/:id/accept', asyncHandler(async (rq, res) => res.json(await mutual.acceptCandidate(idParam(rq)))));
r.post('/mutual/candidates/:id/reject', asyncHandler(async (rq, res) => res.json(await mutual.rejectCandidate(idParam(rq), mutual.rejectSchema.parse(rq.body)))));
r.post('/mutual/participants/:id/leave', asyncHandler(async (rq, res) => res.json(await mutual.setParticipantStatus(idParam(rq), false))));
r.post('/mutual/participants/:id/return', asyncHandler(async (rq, res) => res.json(await mutual.setParticipantStatus(idParam(rq), true))));
r.get('/members/:id/mutual', asyncHandler(async (rq, res) => res.json(await mutual.memberMutual(idParam(rq)))));

/** צא ולמד: מועדון, סדרות והצבעות */
r.get('/study/club', asyncHandler(async (rq, res) => res.json(await study.clubOverview(rq.query.year ? Number(rq.query.year) : undefined))));
r.post('/study/club/candidates', asyncHandler(async (rq, res) => res.status(201).json(await study.applyToClub(study.clubApplySchema.parse(rq.body)))));
r.post('/study/candidates/:id/decide', asyncHandler(async (rq, res) => res.json(await study.decideCandidate(idParam(rq), study.decideSchema.parse(rq.body)))));
r.post('/study/club/members/:id/deactivate', asyncHandler(async (rq, res) => res.json(await study.setMemberStatus(idParam(rq), false))));
r.post('/study/club/members/:id/keep', asyncHandler(async (rq, res) => res.json(await clubAdmin.keepInClub(idParam(rq)))));
r.post('/study/club/broadcast', asyncHandler(async (rq, res) => res.json(await clubAdmin.broadcastToClub(clubAdmin.broadcastSchema.parse(rq.body)))));
r.post('/study/club/members/:id/activate', asyncHandler(async (rq, res) => res.json(await study.setMemberStatus(idParam(rq), true))));
r.post('/study/club/reasons', asyncHandler(async (rq, res) => res.status(201).json(await study.addReason(study.reasonSchema.parse(rq.body)))));
r.put('/study/club/reasons/:id', asyncHandler(async (rq, res) => res.json(await study.updateReason(idParam(rq), study.reasonSchema.parse(rq.body)))));
r.get('/study/vouchers', asyncHandler(async (_rq, res) => res.json(await vouchers.catalog())));
r.post('/study/vouchers', asyncHandler(async (rq, res) => res.status(201).json(await vouchers.createVoucher(vouchers.voucherSchema.parse(rq.body)))));
r.put('/study/vouchers/:id', asyncHandler(async (rq, res) => res.json(await vouchers.updateVoucher(idParam(rq), vouchers.voucherSchema.parse(rq.body)))));
r.get('/study/vouchers/:id/image', asyncHandler(async (rq, res) => {
  const f = await vouchers.readVoucherImage(idParam(rq));
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
}));
r.post('/study/vouchers/:id/image', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await vouchers.setVoucherImage(idParam(rq), rq.body, fileName(rq.query.name)))));
r.delete('/study/vouchers/:id/image', asyncHandler(async (rq, res) => res.json(await vouchers.removeVoucherImage(idParam(rq)))));
r.post('/study/vouchers/:id/codes', asyncHandler(async (rq, res) => res.json(await vouchers.addCodes(idParam(rq), vouchers.codesSchema.parse(rq.body).codes))));
r.post('/study/voucher-issues/:id/handled', asyncHandler(async (rq, res) => res.json(await vouchers.markHandled(idParam(rq), vouchers.handleSchema.parse(rq.body).note))));
r.post('/study/voucher-issues/:id/cancel', asyncHandler(async (rq, res) => res.json(await vouchers.cancelIssue(idParam(rq), vouchers.handleSchema.parse(rq.body).note))));
r.get('/study/voucher-payments', asyncHandler(async (rq, res) => res.json(await vouchers.settlement(vouchers.settlementQuerySchema.parse(rq.query)))));
r.post('/study/voucher-payments', asyncHandler(async (rq, res) => res.status(201).json(await vouchers.closeSettlement(vouchers.paymentSchema.parse(rq.body)))));
r.get('/study/club/mails', asyncHandler(async (_rq, res) => res.json(await clubAdmin.clubMails())));
r.get('/study/points/key', asyncHandler(async (_rq, res) => res.json(await points.pointsKey())));
r.get('/study/grants', asyncHandler(async (_rq, res) => res.json(grantTable())));
r.put('/study/points/key', asyncHandler(async (rq, res) => res.json(await points.updateKey(points.keyUpdateSchema.parse(rq.body)))));
r.get('/study/points/settings', asyncHandler(async (_rq, res) => res.json(await points.getSettings())));
r.put('/study/points/settings', asyncHandler(async (rq, res) => res.json(await points.saveSettings(points.settingsSchema.parse(rq.body)))));
r.post('/study/club/remind', asyncHandler(async (rq, res) => res.json(await study.sendClubReminder(study.reminderSchema.parse(rq.body).kind))));
r.put('/study/registrations/:id/bonus', asyncHandler(async (rq, res) => res.json(await study.setBonus(idParam(rq), study.bonusSchema.parse(rq.body).points))));
r.post('/study/series/:id/points-close', asyncHandler(async (rq, res) => res.json(await study.closePoints(idParam(rq), true))));
r.post('/study/series/:id/points-reopen', asyncHandler(async (rq, res) => res.json(await study.closePoints(idParam(rq), false))));
r.get('/study/lecturers', asyncHandler(async (_rq, res) => res.json(await study.lecturers())));
r.get('/study/series', asyncHandler(async (_rq, res) => res.json(await study.listSeries())));
r.post('/study/series', asyncHandler(async (rq, res) => res.status(201).json(await study.createSeries(study.seriesCreateSchema.parse(rq.body)))));
r.get('/study/series/:id/questions', asyncHandler(async (rq, res) => res.json(await seriesQ.listQuestions(idParam(rq)))));
r.post('/study/series/:id/questions', asyncHandler(async (rq, res) => res.status(201).json(await seriesQ.addQuestion(idParam(rq), seriesQ.questionSchema.parse(rq.body)))));
r.put('/study/series/:id/questions-order', asyncHandler(async (rq, res) => res.json(await seriesQ.reorderQuestions(idParam(rq), seriesQ.reorderSchema.parse(rq.body).ids))));
r.put('/study/series-questions/:id', asyncHandler(async (rq, res) => res.json(await seriesQ.updateQuestion(idParam(rq), seriesQ.questionSchema.parse(rq.body)))));
r.delete('/study/series-questions/:id', asyncHandler(async (rq, res) => res.json(await seriesQ.deleteQuestion(idParam(rq)))));
r.get('/study/series/:id/finance', asyncHandler(async (rq, res) => res.json(await study.seriesFinance(idParam(rq)))));
r.get('/study/series/:id/feedback', asyncHandler(async (rq, res) => res.json(await study.seriesFeedback(idParam(rq)))));
r.get('/study/series/:id', asyncHandler(async (rq, res) => res.json(await study.seriesDetail(idParam(rq)))));
// תמונות הסדרה לאתר. נתיב מפורש לכל תמונה, כדי שכלל ההרשאה יחול על כתובות קבועות
for (const kind of ['card', 'main'] as const) {
  const path = `/study/series/:id/images/${kind}`;
  const send = (res: Parameters<Parameters<typeof asyncHandler>[0]>[1], f: { mime: string; content: unknown }) => res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
  r.get(path, asyncHandler(async (rq, res) => { send(res, await seriesImages.readImage(idParam(rq), kind)); }));
  r.get(`${path}/original`, asyncHandler(async (rq, res) => { send(res, await seriesImages.readOriginal(idParam(rq), kind)); }));
  r.post(path, rawFile, asyncHandler(async (rq, res) => {
    await seriesImages.setImage(idParam(rq), kind, rq.body, fileName(rq.query.name));
    res.status(201).json(await study.seriesDetail(idParam(rq)));
  }));
  r.post(`${path}/original`, rawFile, asyncHandler(async (rq, res) => {
    await seriesImages.setOriginal(idParam(rq), kind, rq.body, fileName(rq.query.name));
    res.status(201).json(await study.seriesDetail(idParam(rq)));
  }));
  r.delete(path, asyncHandler(async (rq, res) => {
    await seriesImages.removeImage(idParam(rq), kind);
    res.json(await study.seriesDetail(idParam(rq)));
  }));
}
r.put('/study/series/:id', asyncHandler(async (rq, res) => res.json(await study.updateSeries(idParam(rq), study.seriesUpdateSchema.parse(rq.body)))));
r.post('/study/series/:id/sessions', asyncHandler(async (rq, res) => res.json(await study.addSession(idParam(rq), study.sessionSchema.parse(rq.body)))));
r.put('/study/sessions/:id', asyncHandler(async (rq, res) => res.json(await study.updateSession(idParam(rq), study.sessionSchema.parse(rq.body)))));
r.delete('/study/sessions/:id', asyncHandler(async (rq, res) => res.json(await study.deleteSession(idParam(rq)))));
r.put('/study/sessions/:id/attendance', asyncHandler(async (rq, res) => res.json(await study.markAttendance(idParam(rq), study.attendanceSchema.parse(rq.body)))));
r.put('/study/sessions/:id/attendance-mark', asyncHandler(async (rq, res) => res.json(await studyLinks.markOne(idParam(rq), studyLinks.markOneSchema.parse(rq.body)))));
r.post('/study/sessions/:id/attendance-link', asyncHandler(async (rq, res) => res.json(await studyLinks.sendAttendanceLink(idParam(rq), studyLinks.sendLinkSchema.parse(rq.body ?? {})))));
r.post('/study/series/:id/registrations', asyncHandler(async (rq, res) => res.status(201).json(await study.addRegistration(idParam(rq), study.registerSchema.parse(rq.body)))));
r.post('/study/registrations/:id/decide', asyncHandler(async (rq, res) => res.json(await study.decideRegistration(idParam(rq), study.registrationDecisionSchema.parse(rq.body)))));
r.get('/study/votes', asyncHandler(async (rq, res) => res.json(await study.voteOverview(['open', 'last'].includes(String(rq.query.sort)) ? (String(rq.query.sort) as 'open' | 'last') : 'votes'))));
r.post('/study/votes/items', asyncHandler(async (rq, res) => res.status(201).json(await study.addVoteItem(study.voteItemSchema.parse(rq.body)))));
r.put('/study/votes/items/:id', asyncHandler(async (rq, res) => res.json(await study.updateVoteItem(idParam(rq), study.voteItemUpdateSchema.parse(rq.body)))));
r.delete('/study/votes/items/:id', asyncHandler(async (rq, res) => res.json(await study.deleteVoteItem(idParam(rq)))));
r.get('/members/:id/study', asyncHandler(async (rq, res) => res.json(await study.memberStudy(idParam(rq)))));

/** אנשי צוות: כרטיס, תעודות והכשרות */
r.get('/staff', asyncHandler(async (_rq, res) => res.json(await staff.listStaff())));
r.post('/staff', asyncHandler(async (rq, res) => res.status(201).json(await staff.createStaff(staff.staffCreateSchema.parse(rq.body)))));
r.get('/staff/:id', asyncHandler(async (rq, res) => res.json(await staff.staffCard(idParam(rq)))));
r.put('/staff/:id', asyncHandler(async (rq, res) => res.json(await staff.updateStaff(idParam(rq), staff.staffUpdateSchema.parse(rq.body)))));
r.post('/staff/:id/files', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await staff.addStaffFile(idParam(rq), rq.body, fileName(rq.query.name)))));
r.get('/staff/:id/files/:fileId/download', asyncHandler(async (rq, res) => {
  const f = await staff.readStaffFile(idParam(rq), idParam(rq, 'fileId'));
  res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  res.send(f.content);
}));
