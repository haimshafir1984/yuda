import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import { Kind, REMOVABLE, listRemoved, setRemoved } from '../services/removedService';

export const removedRouter = Router();
for (const kind of Object.keys(REMOVABLE) as Kind[]) {
  removedRouter.get(`/removed/${kind}`, asyncHandler(async (_req, res) => res.json(await listRemoved(kind))));
  for (const [action, removed] of [['hide', true], ['unhide', false]] as const)
    removedRouter.post(`/removed/${kind}/:id/${action}`, asyncHandler(async (req, res) => res.json(await setRemoved(kind, idParam(req), removed))));
}
