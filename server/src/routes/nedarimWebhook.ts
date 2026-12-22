import express, { Router } from 'express';
import { asyncHandler } from '../http';
import { handleCallback } from '../services/copayPaymentService';

/** עדכון מנדרים פלוס על תשלום השתתפות עצמית. הגוף נשאר גולמי (Buffer) לאימות החתימה */
export const nedarimWebhookRouter = Router();
nedarimWebhookRouter.post('/:ref', express.raw({ type: () => true, limit: '100kb' }), asyncHandler(async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const out = await handleCallback(String(req.params.ref), body, req.headers, req.ip);
  res.status(out.http).json(out.body);
}));
