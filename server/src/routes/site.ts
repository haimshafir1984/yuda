/**
 * ממשק לאתר העמותה, גרסה 1. התיעוד לבונה האתר: docs/site-api.md.
 * שינוי שובר (שם שדה, משמעות, קוד שגיאה) מחייב גרסה חדשה.
 */
import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as intake from '../intake/intakeService';
import * as contact from '../services/contactService';
import * as pub from '../services/publicService';
import * as scholarships from '../services/scholarshipService';
import * as mutualSvc from '../services/mutualService';
import * as study from '../services/studyService';
import * as seriesImages from '../services/seriesImages';
import * as site from '../services/siteService';
import * as soon from '../services/soonService';
import * as vote from '../services/voteService';
import { crmUrl } from '../lib/crmLinks';
import { publicPhoneSchema, publicRegisterSchema } from '../validation';
import { fileName, rawFile } from './treatmentExtras';

export const siteRouter = Router();
const r = siteRouter;

const memberByPhone = (body: unknown) => pub.findMemberByPhone(publicPhoneSchema.parse(body).phone);

// ---------- סדנאות ואירועים ----------
r.get('/activities', asyncHandler(async (req, res) => res.json(await site.listActivities(site.activityQuerySchema.parse(req.query)))));
r.get('/activities/:id', asyncHandler(async (req, res) => res.json(await site.getActivity(idParam(req)))));

r.get('/activities/:id/images/:kind', asyncHandler(async (req, res) => {
  const f = await site.getActivityImage(idParam(req), req.params.kind);
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600' }).send(f.content);
}));

// ---------- רישום ----------
r.post('/activities/:id/check', asyncHandler(async (req, res) => res.json(await pub.publicCheck(idParam(req), publicPhoneSchema.parse(req.body).phone))));
// הטלפון בכותרת ולא בכתובת, כדי שלא יישמר ביומנים
r.post('/activities/:id/answer-files', rawFile, asyncHandler(async (req, res) =>
  res.status(201).json(await pub.publicUploadAnswer(idParam(req), String(req.headers['x-phone'] ?? ''), req.body, fileName(req.query.name)))));
r.post('/activities/:id/register', asyncHandler(async (req, res) => {
  const body = publicRegisterSchema.extend({ payment: site.paymentSchema.optional() }).parse(req.body);
  await site.assertPaymentFits(idParam(req), body.payment);
  const result = await pub.publicRegister(idParam(req), body.phone, body.answers, body.familyChoice, body.payment);
  res.status(201).json(result);
}));
r.post('/activities/:id/waitlist', asyncHandler(async (req, res) => {
  const body = publicRegisterSchema.parse(req.body);
  res.status(201).json(await pub.publicJoinWaitlist(idParam(req), body.phone, body.answers));
}));

// ---------- "בקרוב", "הצביעו והשפיעו" ורעיונות ----------
r.get('/soon', asyncHandler(async (_req, res) => res.json((await soon.publicSoon()).map((x) => ({ ...x, editUrl: crmUrl('/workshops/soon') })))));
r.get(['/soon/:id/image', '/soon/:id/images/card'], asyncHandler(async (req, res) => {
  const f = await soon.readImage(idParam(req), true);
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600' }).send(f.content);
}));
r.post('/soon/:id/interest', asyncHandler(async (req, res) => res.json(await soon.addInterest(idParam(req), await memberByPhone(req.body)))));
r.get('/proposals', asyncHandler(async (_req, res) => res.json((await vote.publicProposals()).map((x) => ({ ...x, editUrl: crmUrl('/workshops/vote') })))));
r.post('/proposals/:id/vote', asyncHandler(async (req, res) => res.json(await vote.vote(idParam(req), await memberByPhone(req.body)))));
r.post('/ideas', asyncHandler(async (req, res) => res.status(201).json(await site.submitIdea(site.ideaSchema.parse(req.body)))));

// ---------- תכנית מלגות לסטודנטים ----------
r.get('/scholarships/cycles', asyncHandler(async (_req, res) => res.json({ items: (await scholarships.publicCycles()).map((x) => ({ ...x, editUrl: crmUrl(`/scholarships/${x.id}`) })) })));
r.post('/scholarships/cycles/:id/apply', asyncHandler(async (req, res) => res.status(201).json(await site.applyForScholarship(idParam(req), site.scholarshipApplySchema.parse(req.body)))));
r.get('/mutual/cycles', asyncHandler(async (_req, res) => res.json({ items: (await mutualSvc.publicCycles()).map((x) => ({ ...x, editUrl: crmUrl(`/mutual/${x.id}`) })) })));
r.post('/mutual/cycles/:id/apply', asyncHandler(async (req, res) => res.status(201).json(await site.applyForMutual(idParam(req), site.mutualApplySchema.parse(req.body)))));
r.post('/scholarships/reminder', asyncHandler(async (req, res) => res.status(201).json(await site.requestScholarshipReminder(site.reminderSchema.parse(req.body)))));

// ---------- צא ולמד: מועדון, סדרות והצבעות ----------
r.get('/study/series', asyncHandler(async (_req, res) => res.json({ items: (await study.openSeries()).map((x) => ({ ...x, editUrl: crmUrl(`/study?tab=series&series=${x.id}`) })) })));
r.get('/study/series/:id/images/:kind', asyncHandler(async (req, res) => {
  const f = await seriesImages.readImage(idParam(req), seriesImages.seriesImageKind(String(req.params.kind)), true);
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600' }).send(f.content);
}));
r.post('/study/club/apply', asyncHandler(async (req, res) => res.status(201).json(await site.applyToStudyClub(site.studyApplySchema.parse(req.body)))));
r.post('/study/series/:id/register', asyncHandler(async (req, res) => res.status(201).json(await site.registerToStudySeries(idParam(req), site.studyRegisterSchema.parse(req.body)))));
r.get('/study/votes', asyncHandler(async (_req, res) => {
  const v = await study.openVoteItems();
  const link = <T extends object>(x: T) => ({ ...x, editUrl: crmUrl('/study?tab=votes') });
  res.json({ options: v.options.map(link), topics: v.topics.map(link), ideas: v.ideas.map(link) });
}));
r.post('/study/votes', asyncHandler(async (req, res) => res.status(201).json(await site.castStudyVote(site.studyVoteSchema.parse(req.body)))));

// ---------- הצטרפות, בקשות סיוע ויצירת קשר ----------
r.get('/join/options', (_req, res) => res.json(site.JOIN_OPTIONS));
r.post('/join', asyncHandler(async (req, res) => {
  await intake.submitJoin(intake.joinSchema.parse(req.body));
  res.status(201).json({ ok: true, message: site.JOIN_MESSAGE }); // לא מחזירים את תוצאת הסינון
}));
r.get('/aid-requests/categories', asyncHandler(async (_req, res) => res.json(await site.aidCategories())));
r.post('/aid-requests', asyncHandler(async (req, res) => res.status(201).json(await site.submitAidRequest(site.aidSchema.parse(req.body)))));
r.post('/contact', asyncHandler(async (req, res) => {
  await contact.submitContact(contact.contactSchema.parse(req.body));
  res.status(201).json({ ok: true, message: 'תודה, ההודעה נשלחה' });
}));

/** מסך הצוות לפניות "יצירת קשר". אחרי אכיפת ההרשאות */
export const contactStaffRouter = Router();
contactStaffRouter.get('/contact-messages/new-count', asyncHandler(async (_req, res) => res.json(await contact.countNewContacts())));
contactStaffRouter.get('/contact-messages', asyncHandler(async (_req, res) => res.json(await contact.listContacts())));
contactStaffRouter.patch('/contact-messages/:id', asyncHandler(async (req, res) =>
  res.json(await contact.setContactStatus(idParam(req), contact.contactStatusSchema.parse(req.body).status))));
