import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as members from '../services/memberService';
import { currentUser } from '../auth/context';
import { memberNoteSchema, memberSchema, preferencesSchema, restrictionSchema } from '../validation';

export const membersRouter = Router();

/** רכז של פעילות ספציפית רואה מתוך כרטיס החבר רק שם וטלפון */
const limited = () => currentUser()?.role === 'PROGRAM_COORDINATOR';
const nameAndPhone = (m: { id: number; firstName: string; lastName: string; fullName: string; phone: string }) => ({ id: m.id, firstName: m.firstName, lastName: m.lastName, fullName: m.fullName, phone: m.phone });

membersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = req.query;
    const result = (
      await members.listMembers({
        q: q.q as string | undefined,
        gender: q.gender as string | undefined,
        nationalInsurance: q.nationalInsurance as string | undefined,
        studyClub: q.studyClub as string | undefined,
        status: q.status as string | undefined,
        selectable: q.selectable as string | undefined,
        hidden: q.hidden as string | undefined,
        sort: q.sort as string | undefined,
        order: q.order as string | undefined,
        page: q.page ? Number(q.page) : undefined,
        pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      })
    );
    res.json(limited() ? { ...result, items: result.items.map(nameAndPhone) } : result);
  }),
);

membersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    res.status(201).json(await members.createMember(memberSchema.parse(req.body)));
  }),
);

membersRouter.get('/:id', asyncHandler(async (req, res) => {
  const m = await members.getMember(idParam(req));
  res.json(limited() ? nameAndPhone(m) : { ...m, nationalInsuranceSince: m.nationalInsurance ? await members.nationalInsuranceSince(m.id) : null });
}));

membersRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(await members.updateMember(idParam(req), memberSchema.parse(req.body)));
  }),
);

membersRouter.patch(
  '/:id/preferences',
  asyncHandler(async (req, res) => {
    res.json(await members.updatePreferences(idParam(req), preferencesSchema.parse(req.body).preferredChannel));
  }),
);

for (const [action, hidden] of [['hide', true], ['unhide', false]] as const)
  membersRouter.post(`/:id/${action}`, asyncHandler(async (req, res) => res.json(await members.setHidden(idParam(req), hidden))));

membersRouter.get('/:id/activity', asyncHandler(async (req, res) => res.json(await members.memberActivity(idParam(req)))));
membersRouter.get('/:id/session-attendance', asyncHandler(async (req, res) => res.json(await members.memberSessionAttendance(idParam(req)))));
membersRouter.get('/:id/workshop-payments', asyncHandler(async (req, res) => res.json(await members.memberWorkshopPayments(idParam(req)))));
membersRouter.get('/:id/exceptions', asyncHandler(async (req, res) => res.json(await members.memberExceptions(idParam(req)))));

membersRouter.get('/:id/restrictions', asyncHandler(async (req, res) => res.json(await members.listRestrictions(idParam(req)))));

membersRouter.post(
  '/:id/restrictions',
  asyncHandler(async (req, res) => {
    const body = restrictionSchema.parse(req.body);
    await members.addRestriction(idParam(req), body.workshopId, body.reason, body.kind);
    res.status(201).json(await members.listRestrictions(idParam(req)));
  }),
);

membersRouter.delete(
  '/:id/restrictions/:restrictionId',
  asyncHandler(async (req, res) => {
    await members.removeRestriction(idParam(req), Number(req.params.restrictionId));
    res.json(await members.listRestrictions(idParam(req)));
  }),
);

membersRouter.get('/:id/notes', asyncHandler(async (req, res) => res.json(await members.listNotes(idParam(req)))));

membersRouter.post(
  '/:id/notes',
  asyncHandler(async (req, res) => {
    const body = memberNoteSchema.parse(req.body);
    res.status(201).json(await members.addNote(idParam(req), body.text, body.author));
  }),
);
