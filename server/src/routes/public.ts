import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as pub from '../services/publicService';
import * as rsvp from '../services/rsvpService';
import * as shabbat from '../services/shabbatService';
import * as therapistReport from '../services/therapistReportService';
import * as treatmentFeedback from '../services/treatmentFeedbackService';
import * as copayPayment from '../services/copayPaymentService';
import { fileName, rawFile } from './treatmentExtras';
import * as soon from '../services/soonService';
import * as vote from '../services/voteService';
import { z } from 'zod';
import * as forms from '../forms/formsService';
import * as intake from '../intake/intakeService';
import { questionnaireSchema } from '../intake/questionnaire';
import * as attendanceLinks from '../services/attendanceLinkService';
import * as studyAttendance from '../services/studyAttendanceLinks';
import { readVoucherImage } from '../services/studyVoucherService';
import { publicPhoneSchema, publicRegisterSchema } from '../validation';

export const publicRouter = Router();

publicRouter.get('/workshops/:id', asyncHandler(async (req, res) => res.json(await pub.getPublicWorkshop(idParam(req)))));

// הטלפון בכותרת ולא בכתובת, כדי שלא יישמר ביומנים
publicRouter.post('/workshops/:id/answer-files', rawFile, asyncHandler(async (req, res) =>
  res.status(201).json(await pub.publicUploadAnswer(idParam(req), String(req.headers['x-phone'] ?? ''), req.body, fileName(req.query.name)))));

publicRouter.post(
  '/workshops/:id/check',
  asyncHandler(async (req, res) => {
    res.json(await pub.publicCheck(idParam(req), publicPhoneSchema.parse(req.body).phone));
  }),
);

publicRouter.post(
  '/workshops/:id/register',
  asyncHandler(async (req, res) => {
    const body = publicRegisterSchema.parse(req.body);
    res.status(201).json(await pub.publicRegister(idParam(req), body.phone, body.answers, body.familyChoice));
  }),
);

// ----- קבלת חברים: טופס הצטרפות, תגובה להזמנה ושאלון היכרות (קישורים אישיים, בלי כניסת צוות) -----
publicRouter.post('/join', asyncHandler(async (req, res) => {
  const r = await intake.submitJoin(intake.joinSchema.parse(req.body));
  res.status(201).json({ ok: true, id: r.id }); // לא מחזירים את תוצאת הסינון למגיש
}));
publicRouter.get('/invitations/:token', asyncHandler(async (req, res) => res.json(await intake.getInvitation(String(req.params.token)))));
publicRouter.post('/invitations/:token/respond', asyncHandler(async (req, res) => res.json(await intake.respondInvitation(String(req.params.token), intake.respondSchema.parse(req.body)))));
publicRouter.get('/questionnaires/:token', asyncHandler(async (req, res) => res.json(await intake.getQuestionnaire(String(req.params.token)))));
publicRouter.post('/questionnaires/:token', asyncHandler(async (req, res) => res.json(await intake.submitQuestionnaire(String(req.params.token), questionnaireSchema.parse(req.body)))));

// ----- שאלונים ומשובים: קישור להפצה, והזדהות בטלפון -----
publicRouter.get('/forms/:token', asyncHandler(async (req, res) => res.json(await forms.publicInfo(String(req.params.token)))));
publicRouter.post('/forms/:token/open', asyncHandler(async (req, res) => res.json(await forms.publicOpen(String(req.params.token), forms.identifySchema.parse(req.body).phone))));
publicRouter.post('/forms/:token/submit', asyncHandler(async (req, res) => res.status(201).json(await forms.publicSubmit(String(req.params.token), forms.submitSchema.parse(req.body)))));

// ----- רשימת המתנה, קישור התזכורת, "בקרוב" ו"הצביעו והשפיעו" -----
publicRouter.post('/workshops/:id/waitlist', asyncHandler(async (req, res) => {
  const body = publicRegisterSchema.parse(req.body);
  res.status(201).json(await pub.publicJoinWaitlist(idParam(req), body.phone, body.answers));
}));
publicRouter.get('/rsvp/:token', asyncHandler(async (req, res) => res.json(await rsvp.rsvpInfo(String(req.params.token)))));
publicRouter.post('/rsvp/:token/confirm', asyncHandler(async (req, res) => res.json(await rsvp.rsvpConfirm(String(req.params.token)))));
// תמונת שובר באזור האישי (תמונת שיווק של ההטבה, בלי מידע אישי)
publicRouter.get('/study/voucher-image/:id', asyncHandler(async (req, res) => {
  const f = await readVoucherImage(Number(req.params.id));
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=300' }).send(f.content);
}));
publicRouter.get('/attendance/:token', asyncHandler(async (req, res) => res.json(await attendanceLinks.attendanceLinkInfo(String(req.params.token)))));
publicRouter.put('/attendance/:token', asyncHandler(async (req, res) => res.json(await attendanceLinks.markViaLink(String(req.params.token), attendanceLinks.markSchema.parse(req.body)))));
publicRouter.post('/attendance/:token/mark-absent', asyncHandler(async (req, res) => res.json(await attendanceLinks.markRemainingViaLink(String(req.params.token)))));
publicRouter.get('/study-attendance/:token', asyncHandler(async (req, res) => res.json(await studyAttendance.linkInfo(String(req.params.token)))));
publicRouter.put('/study-attendance/:token', asyncHandler(async (req, res) => res.json(await studyAttendance.markViaLink(String(req.params.token), studyAttendance.markOneSchema.parse(req.body)))));
publicRouter.get('/shabbat/:token', asyncHandler(async (req, res) => res.json(await shabbat.shabbatInfo(String(req.params.token)))));
publicRouter.post('/shabbat/:token/confirm', asyncHandler(async (req, res) => res.json(await shabbat.shabbatConfirm(String(req.params.token)))));
publicRouter.post('/shabbat/:token/decline', asyncHandler(async (req, res) => res.json(await shabbat.shabbatDecline(String(req.params.token)))));
publicRouter.post('/rsvp/:token/cancel', asyncHandler(async (req, res) => res.json(await rsvp.rsvpCancel(String(req.params.token)))));

const memberByPhone = async (body: unknown) => pub.findMemberByPhone(publicPhoneSchema.parse(body).phone);
publicRouter.get('/soon', asyncHandler(async (_req, res) => res.json(await soon.publicSoon())));
publicRouter.post('/soon/:id/interest', asyncHandler(async (req, res) => res.json(await soon.addInterest(idParam(req), await memberByPhone(req.body)))));
publicRouter.get('/vote', asyncHandler(async (_req, res) => res.json(await vote.publicProposals())));
publicRouter.post('/vote', asyncHandler(async (req, res) => {
  const { proposalId } = z.object({ proposalId: z.number().int().positive() }).parse(req.body);
  res.json(await vote.vote(proposalId, await memberByPhone(req.body)));
}));
publicRouter.post('/vote/idea', asyncHandler(async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1, 'יש לכתוב את הרעיון').max(2000) }).parse(req.body);
  res.status(201).json(await vote.addIdea(await memberByPhone(req.body), text));
}));

// ----- דוח מטפל חודשי בקישור אישי -----
publicRouter.get('/therapist-report/:token', asyncHandler(async (req, res) => res.json(await therapistReport.publicForm(String(req.params.token)))));
publicRouter.post('/therapist-report/:token/files', rawFile, asyncHandler(async (req, res) => res.status(201).json(await therapistReport.publicUpload(String(req.params.token), req.body, fileName(req.query.name)))));
publicRouter.post('/therapist-report/:token', asyncHandler(async (req, res) => res.status(201).json(await therapistReport.publicSubmit(String(req.params.token), therapistReport.submitSchema.parse(req.body)))));

// ----- תשלום השתתפות עצמית בשפ"ח (נדרים פלוס), בקישור אישי -----
publicRouter.get('/treatment-copay/:token', asyncHandler(async (req, res) => res.json(await copayPayment.publicCopay(String(req.params.token)))));
publicRouter.post('/treatment-copay/:token/start', asyncHandler(async (req, res) => res.status(201).json(await copayPayment.startPayment(String(req.params.token)))));
publicRouter.get('/treatment-copay/:token/status', asyncHandler(async (req, res) => res.json(await copayPayment.paymentStatus(String(req.params.token)))));

// ----- משוב מטופל בשפ"ח, בקישור אישי -----
publicRouter.get('/treatment-feedback/:token', asyncHandler(async (req, res) => res.json(await treatmentFeedback.publicFeedback(String(req.params.token)))));
publicRouter.post('/treatment-feedback/:token', asyncHandler(async (req, res) => res.status(201).json(await treatmentFeedback.submitFeedback(String(req.params.token), treatmentFeedback.answerSchema.parse(req.body).answers))));
