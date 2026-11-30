import { Router } from 'express';
import { asyncHandler, idParam } from '../http';
import * as vendors from '../services/vendorService';
import { fileName, rawFile } from './treatmentExtras';

export const vendorsRouter = Router();
const r = vendorsRouter;
const q = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

r.get('/vendors', asyncHandler(async (rq, res) => res.json({
  meta: await vendors.vendorMeta(),
  items: await vendors.listVendors({ q: q(rq.query.q), kind: q(rq.query.kind), domainId: Number(rq.query.domainId) || undefined, flag: q(rq.query.flag) }),
})));
r.post('/vendors', asyncHandler(async (rq, res) => res.status(201).json(await vendors.createVendor(vendors.vendorSchema.parse(rq.body)))));
r.get('/vendors/:id', asyncHandler(async (rq, res) => res.json({ meta: await vendors.vendorMeta(), vendor: await vendors.getVendor(idParam(rq)) })));
r.put('/vendors/:id', asyncHandler(async (rq, res) => res.json(await vendors.updateVendor(idParam(rq), vendors.vendorSchema.parse(rq.body)))));

r.post('/vendors/:id/therapists', asyncHandler(async (rq, res) => res.status(201).json(await vendors.addTherapist(idParam(rq), vendors.multiTherapistSchema.parse(rq.body)))));
r.put('/vendors/:id/therapists/:therapistId', asyncHandler(async (rq, res) => res.json(await vendors.updateTherapist(idParam(rq), idParam(rq, 'therapistId'), vendors.multiTherapistSchema.parse(rq.body)))));

r.post('/vendor-uploads', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await vendors.uploadPendingContract(rq.body, fileName(rq.query.name)))));
r.post('/vendors/:id/files', rawFile, asyncHandler(async (rq, res) => res.status(201).json(
  await vendors.addVendorFile(idParam(rq), String(rq.query.category ?? ''), Number(rq.query.therapist) || null, rq.body, fileName(rq.query.name)),
)));
r.get('/vendors/:id/files/:fileId/download', asyncHandler(async (rq, res) => {
  const f = await vendors.readVendorFile(idParam(rq), idParam(rq, 'fileId'));
  res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  res.send(f.content);
}));

r.post('/vendors/:id/guidelines', asyncHandler(async (rq, res) => res.json(await vendors.sendGuidelines(idParam(rq)))));

r.post('/vendor-domains', asyncHandler(async (rq, res) => res.status(201).json(await vendors.createDomain(vendors.domainSchema.parse(rq.body)))));
r.put('/vendor-domains/:id', asyncHandler(async (rq, res) => res.json(await vendors.updateDomain(idParam(rq), vendors.domainSchema.parse(rq.body)))));
