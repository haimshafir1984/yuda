import { Router } from 'express';
import { asyncHandler } from '../http';
import * as reports from '../services/reportService';

export const reportsRouter = Router();

const send = (kind: 'activity' | 'members') => asyncHandler(async (req, res) => {
  const q = reports.reportQuerySchema.parse(req.query);
  if (q.format === 'csv') {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="report-${kind}.csv"` });
    res.send(kind === 'activity' ? await reports.activityCsv(q) : await reports.membersCsv(q));
    return;
  }
  res.json(kind === 'activity' ? await reports.activityReport(q) : await reports.membersReport(q));
});
reportsRouter.get('/reports/activity', send('activity'));
reportsRouter.get('/reports/members', send('members'));
