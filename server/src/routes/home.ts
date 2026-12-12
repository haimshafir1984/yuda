import { Router } from 'express';
import { asyncHandler } from '../http';
import * as home from '../services/homeService';

export const homeRouter = Router();

homeRouter.get('/home/pending', asyncHandler(async (_req, res) => res.json(await home.pendingForMe())));
