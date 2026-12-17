import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../http';
import * as home from '../services/homeService';

export const homeRouter = Router();

homeRouter.get('/home/pending', asyncHandler(async (_req, res) => res.json(await home.pendingForMe())));
homeRouter.get('/home/requests-overview', asyncHandler(async (_req, res) => res.json(await home.requestsOverview())));
homeRouter.put('/home/bureaucracy-threshold', asyncHandler(async (req, res) => {
  const { threshold } = z.object({ threshold: z.number({ required_error: 'חסר מספר' }).int('מספר שלם').min(1, 'לפחות 1').max(500, 'עד 500') }).parse(req.body);
  res.json(await home.saveBureaucracyThreshold(threshold));
}));
