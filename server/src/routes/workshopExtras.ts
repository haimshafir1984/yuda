import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, idParam } from '../http';
import { fileName, rawFile } from './treatmentExtras';
import * as rsvp from '../services/rsvpService';
import * as soon from '../services/soonService';
import * as vote from '../services/voteService';
import * as waitlist from '../services/waitlistService';
import { DEFAULTS, SETTING_LABELS, settingsUpdateSchema, updateWorkshopSettings, workshopSettings } from '../services/workshopSettings';

export const workshopExtrasRouter = Router();
const r = workshopExtrasRouter;

// ----- הגדרות כלליות -----
r.get('/workshop-settings', asyncHandler(async (_rq, res) => res.json({ labels: SETTING_LABELS, defaults: DEFAULTS, values: await workshopSettings() })));
r.put('/workshop-settings', asyncHandler(async (rq, res) => res.json({ labels: SETTING_LABELS, defaults: DEFAULTS, values: await updateWorkshopSettings(settingsUpdateSchema.parse(rq.body)) })));

// ----- תזכורות ורשימת המתנה לפעילות -----
r.get('/workshops/:id/reminders', asyncHandler(async (rq, res) => res.json(await rsvp.reminderReport(idParam(rq)))));
r.put('/workshops/:id/reminders', asyncHandler(async (rq, res) => res.json(await rsvp.updateReminderSettings(idParam(rq), rsvp.reminderSettingsSchema.parse(rq.body)))));
r.get('/workshops/:id/waitlist', asyncHandler(async (rq, res) => res.json(await waitlist.getWaitlist(idParam(rq)))));
r.put('/workshops/:id/waitlist', asyncHandler(async (rq, res) => res.json(await waitlist.setWaitlist(idParam(rq), z.object({ enabled: z.boolean() }).parse(rq.body).enabled))));
r.delete('/workshops/:id/waitlist/:entryId', asyncHandler(async (rq, res) => res.json(await waitlist.removeFromWaitlist(idParam(rq), idParam(rq, 'entryId')))));
r.post('/workshops/:id/waitlist/:entryId/register', asyncHandler(async (rq, res) => res.json(await waitlist.registerFromWaitlist(idParam(rq), idParam(rq, 'entryId')))));

// ----- "בקרוב" -----
r.get('/soon', asyncHandler(async (_rq, res) => res.json(await soon.listSoon())));
r.post('/soon', asyncHandler(async (rq, res) => res.status(201).json(await soon.createSoon(soon.soonSchema.parse(rq.body)))));
r.put('/soon/:id', asyncHandler(async (rq, res) => res.json(await soon.updateSoon(idParam(rq), soon.soonSchema.parse(rq.body)))));
r.get('/soon/:id/image', asyncHandler(async (rq, res) => {
  const f = await soon.readImage(idParam(rq), false);
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
}));
r.post('/soon/:id/image', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await soon.setImage(idParam(rq), rq.body, fileName(rq.query.name)))));
r.get('/soon/:id/image/original', asyncHandler(async (rq, res) => {
  const f = await soon.readOriginal(idParam(rq));
  res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
}));
r.post('/soon/:id/image/original', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await soon.setOriginal(idParam(rq), rq.body, fileName(rq.query.name)))));
r.delete('/soon/:id/image', asyncHandler(async (rq, res) => res.json(await soon.removeImage(idParam(rq)))));
r.post('/soon/:id/publish', asyncHandler(async (rq, res) => res.json(await soon.setPublished(idParam(rq), soon.publishSchema.parse(rq.body).published))));
r.post('/soon/:id/send', asyncHandler(async (rq, res) => res.json(await soon.sendToInterested(idParam(rq), soon.soonSendSchema.parse(rq.body)))));

// ----- הצביעו והשפיעו -----
r.get('/proposals', asyncHandler(async (_rq, res) => res.json(await vote.board())));
r.post('/proposals', asyncHandler(async (rq, res) => res.status(201).json(await vote.createProposal(vote.proposalSchema.parse(rq.body)))));
r.put('/proposals/:id', asyncHandler(async (rq, res) => res.json(await vote.updateProposal(idParam(rq), vote.proposalSchema.parse(rq.body)))));
