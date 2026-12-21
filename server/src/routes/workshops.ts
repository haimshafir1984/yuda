import * as images from '../services/activityImages';
import { hasAnyRole } from '../auth/roles';
import { prisma } from '../db';
import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as workshops from '../services/workshopService';
import * as regs from '../services/registrationService';
import * as files from '../services/registrationFiles';
import { fileName, rawFile } from './treatmentExtras';
import { currentActorName } from '../auth/context';
import { z } from 'zod';
import * as attendanceLinks from '../services/attendanceLinkService';
import {
  attendanceSchema,
  cancelSchema,
  questionSchema,
  registerSchema,
  sessionSchema,
  sessionTextsSchema,
  workshopCreateSchema,
  workshopUpdateSchema,
} from '../validation';

export const workshopsRouter = Router();

/** משתמשים שאפשר להגדיר כאחראים על פעילות ספציפית */
workshopsRouter.get('/workshop-coordinators', asyncHandler(async (_req, res) => {
  const rows = await prisma.appUser.findMany({ where: { active: true, ...hasAnyRole(['PROGRAM_COORDINATOR']) }, orderBy: { id: 'asc' } });
  res.json(rows.map((u) => ({ id: u.id, name: u.name })));
}));

workshopsRouter.get(
  '/workshops',
  asyncHandler(async (req, res) => {
    const q = req.query;
    res.json(
      await workshops.listWorkshops({
        q: q.q as string | undefined,
        status: q.status as string | undefined,
        kind: q.kind as string | undefined,
        hidden: q.hidden as string | undefined,
        sort: q.sort as string | undefined,
        order: q.order as string | undefined,
      }),
    );
  }),
);

workshopsRouter.post(
  '/workshops',
  asyncHandler(async (req, res) => {
    res.status(201).json(await workshops.createWorkshop(workshopCreateSchema.parse(req.body)));
  }),
);

workshopsRouter.get('/workshops/:id', asyncHandler(async (req, res) => res.json(await workshops.getWorkshop(idParam(req)))));

workshopsRouter.put(
  '/workshops/:id',
  asyncHandler(async (req, res) => {
    res.json(await workshops.updateWorkshop(idParam(req), workshopUpdateSchema.parse(req.body)));
  }),
);

/** פרסום מדומה: משנה סטטוס בתוך המערכת בלבד */
workshopsRouter.post(
  '/workshops/:id/publish',
  asyncHandler(async (req, res) => {
    res.json(await workshops.updateWorkshop(idParam(req), { status: 'PUBLISHED' }));
  }),
);

// ----- תמונות לאתר -----
// נתיב מפורש לכל תמונה, כדי שכלל ההרשאה יחול על כתובות קבועות
for (const kind of ['card', 'main', 'facilitator'] as const) {
  const path = `/workshops/:id/images/${kind}`;
  workshopsRouter.get(path, asyncHandler(async (req, res) => {
    const f = await images.readImage(idParam(req), kind);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
  }));
  workshopsRouter.post(path, rawFile, asyncHandler(async (req, res) => {
    await images.setImage(idParam(req), kind, req.body, fileName(req.query.name));
    res.status(201).json(await workshops.getWorkshop(idParam(req)));
  }));
  workshopsRouter.get(`${path}/original`, asyncHandler(async (req, res) => {
    const f = await images.readOriginal(idParam(req), kind);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store' }).send(f.content);
  }));
  workshopsRouter.post(`${path}/original`, rawFile, asyncHandler(async (req, res) => {
    await images.setOriginal(idParam(req), kind, req.body, fileName(req.query.name));
    res.status(201).json(await workshops.getWorkshop(idParam(req)));
  }));
  workshopsRouter.delete(path, asyncHandler(async (req, res) => {
    await images.removeImage(idParam(req), kind);
    res.json(await workshops.getWorkshop(idParam(req)));
  }));
}
workshopsRouter.post('/workshops/:id/hide', asyncHandler(async (req, res) => res.json(await workshops.setHidden(idParam(req), true))));
workshopsRouter.post('/workshops/:id/unhide', asyncHandler(async (req, res) => res.json(await workshops.setHidden(idParam(req), false))));
workshopsRouter.post('/workshops/:id/unpublish', asyncHandler(async (req, res) => res.json(await workshops.updateWorkshop(idParam(req), { status: 'DRAFT' }))));

// מפגשים
workshopsRouter.put('/workshops/:id/session-texts', asyncHandler(async (req, res) => {
  await workshops.setSessionTexts(idParam(req), sessionTextsSchema.parse(req.body).items);
  res.json(await workshops.listSessions(idParam(req)));
}));
workshopsRouter.get('/workshops/:id/sessions', asyncHandler(async (req, res) => res.json(await workshops.listSessions(idParam(req)))));

workshopsRouter.post(
  '/workshops/:id/sessions',
  asyncHandler(async (req, res) => {
    await workshops.addSession(idParam(req), sessionSchema.parse(req.body));
    res.status(201).json(await workshops.listSessions(idParam(req)));
  }),
);

workshopsRouter.put(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    const s = await workshops.updateSession(idParam(req), sessionSchema.parse(req.body));
    res.json(await workshops.listSessions(s.workshopId));
  }),
);

workshopsRouter.delete(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    await workshops.deleteSession(idParam(req));
    res.status(204).end();
  }),
);

// נוכחות
workshopsRouter.get('/sessions/:id/attendance', asyncHandler(async (req, res) => res.json(await regs.getSessionAttendance(idParam(req)))));

workshopsRouter.put(
  '/sessions/:id/attendance',
  asyncHandler(async (req, res) => {
    const body = attendanceSchema.parse(req.body);
    res.json(await regs.setAttendance(idParam(req), body.registrationId, body.status));
  }),
);

workshopsRouter.post('/sessions/:id/attendance-link', asyncHandler(async (req, res) => res.json(await attendanceLinks.sendAttendanceLink(idParam(req), attendanceLinks.sendLinkSchema.parse(req.body ?? {})))));
workshopsRouter.post('/sessions/:id/attendance/mark-absent', asyncHandler(async (req, res) => res.json(await regs.markRemainingAbsent(idParam(req)))));

// קבצים כתשובה לשאלת הרשמה
workshopsRouter.post('/workshops/:id/answer-files', rawFile, asyncHandler(async (req, res) => {
  const memberId = z.coerce.number().int().positive().parse(req.query.member);
  res.status(201).json(await files.uploadAnswerFile(idParam(req), memberId, req.body, fileName(req.query.name), currentActorName()));
}));
workshopsRouter.get('/registrations/:id/files/:fileid', asyncHandler(async (req, res) => {
  const f = await files.readAnswerFile(idParam(req), idParam(req, 'fileid'));
  res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  res.send(f.content);
}));

// שאלות הרשמה
workshopsRouter.get('/workshops/:id/questions', asyncHandler(async (req, res) => res.json(await workshops.listQuestions(idParam(req)))));

workshopsRouter.post(
  '/workshops/:id/questions',
  asyncHandler(async (req, res) => {
    res.status(201).json(await workshops.addQuestion(idParam(req), questionSchema.parse(req.body)));
  }),
);

workshopsRouter.put(
  '/questions/:id',
  asyncHandler(async (req, res) => {
    res.json(await workshops.updateQuestion(idParam(req), questionSchema.parse(req.body)));
  }),
);

workshopsRouter.delete(
  '/questions/:id',
  asyncHandler(async (req, res) => {
    await workshops.deleteQuestion(idParam(req));
    res.status(204).end();
  }),
);

// הרשמות
workshopsRouter.get(
  '/workshops/:id/registrations',
  asyncHandler(async (req, res) => {
    res.json(await regs.listWorkshopRegistrations(idParam(req), req.query.includeCancelled === 'true'));
  }),
);

workshopsRouter.post(
  '/workshops/:id/registrations',
  asyncHandler(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const reg = await regs.registerMember(body.memberId, idParam(req), body.answers, { source: 'ADMIN', familyChoice: body.familyChoice });
    res.status(201).json({ id: reg.id });
  }),
);

/** בדיקת הגבלות והתאמה לפני הצגת שאלות ההרשמה (ללא יצירת הרשמה) */
workshopsRouter.post(
  '/workshops/:id/registrations/check',
  asyncHandler(async (req, res) => {
    const { memberId } = registerSchema.pick({ memberId: true }).parse(req.body);
    await regs.precheckRegistration(memberId, idParam(req));
    res.json({ ok: true });
  }),
);

workshopsRouter.get('/registrations/:id', asyncHandler(async (req, res) => res.json(await regs.getRegistrationDetails(idParam(req)))));

workshopsRouter.post(
  '/registrations/:id/cancel',
  asyncHandler(async (req, res) => {
    await regs.cancelRegistration(idParam(req), cancelSchema.parse(req.body ?? {}).reason);
    res.json({ ok: true });
  }),
);
