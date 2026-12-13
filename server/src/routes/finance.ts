import { Response, Router } from 'express';
import { z } from 'zod';
import { asyncHandler, idParam } from '../http';
import * as orders from '../services/expenseOrderService';
import * as expenses from '../services/expenseService';
import * as income from '../services/incomeService';
import * as settings from '../services/financeSettingsService';
import { fileName, rawFile } from './treatmentExtras';

export const financeRouter = Router();
const r = financeRouter;
const q = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const n = (v: unknown) => Number(v) || undefined;

const download = (res: Response, f: { mime: string; name: string; content: Buffer }) => {
  res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  res.send(f.content);
};

// ----- טופס הזמנת הוצאות (כל מי שמפעיל פעילויות) -----
r.get('/expense-orders/meta', asyncHandler(async (_rq, res) => res.json(await orders.orderMeta())));
r.get('/expense-orders', asyncHandler(async (_rq, res) => res.json(await orders.myOrders())));
r.post('/expense-orders', asyncHandler(async (rq, res) => res.status(201).json(await orders.createOrder(orders.orderSchema.parse(rq.body)))));
r.post('/expense-orders/uploads', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await orders.uploadOrderFile(rq.body, fileName(rq.query.name)))));

// ----- אזור הכספים -----
r.get('/finance/meta', asyncHandler(async (_rq, res) => res.json(await settings.financeMeta())));
r.get('/finance/todo', asyncHandler(async (_rq, res) => res.json(await expenses.todo())));

r.get('/finance/orders', asyncHandler(async (rq, res) => res.json(await orders.allOrders(q(rq.query.status)))));
r.post('/finance/orders/:id/approve', asyncHandler(async (rq, res) => res.json(await orders.approveOrder(idParam(rq), orders.approveSchema.parse(rq.body)))));
r.post('/finance/orders/:id/reject', asyncHandler(async (rq, res) => res.json(await orders.rejectOrder(idParam(rq), orders.rejectSchema.parse(rq.body).reason))));

r.get('/finance/expenses', asyncHandler(async (rq, res) => res.json(await expenses.listExpenses({
  from: q(rq.query.from), to: q(rq.query.to), status: q(rq.query.status), category: q(rq.query.category), q: q(rq.query.q), sort: q(rq.query.sort),
  subcategoryId: n(rq.query.subcategoryId), vendorId: n(rq.query.vendorId), bodyId: n(rq.query.bodyId),
}))));
r.post('/finance/expenses', asyncHandler(async (rq, res) => res.status(201).json(await expenses.createExpense(expenses.expenseSchema.parse(rq.body)))));
r.put('/finance/expenses/:id', asyncHandler(async (rq, res) => res.json(await expenses.updateExpense(idParam(rq), rq.body))));
r.post('/finance/expenses/:id/pay', asyncHandler(async (rq, res) => res.json(await expenses.markPaid(idParam(rq), expenses.paySchema.parse(rq.body)))));
r.post('/finance/expenses/:id/unpay', asyncHandler(async (rq, res) => res.json(await expenses.unmarkPaid(idParam(rq)))));
r.post('/finance/expenses/:id/cancel', asyncHandler(async (rq, res) => res.json(await expenses.cancelExpense(idParam(rq), expenses.cancelSchema.parse(rq.body).reason))));
r.post('/finance/expenses/:id/reviewed', asyncHandler(async (rq, res) => res.json(await expenses.markReviewed(idParam(rq)))));
r.post('/finance/expenses/:id/files', rawFile, asyncHandler(async (rq, res) => res.status(201).json(await expenses.addInvoice(idParam(rq), rq.body, fileName(rq.query.name)))));
// ----- הכנסות -----
r.get('/finance/income', asyncHandler(async (_rq, res) => res.json(await income.overview())));
r.post('/finance/income/funds', asyncHandler(async (rq, res) => res.status(201).json(await income.createFund(income.fundSchema.parse(rq.body)))));
r.post('/finance/income/parties', asyncHandler(async (rq, res) => res.status(201).json(await income.createParty(income.partySchema.parse(rq.body)))));
r.post('/finance/income/units', asyncHandler(async (rq, res) => res.status(201).json(await income.createUnit(income.unitSchema.parse(rq.body)))));
r.post('/finance/income/units/:id/lines', asyncHandler(async (rq, res) => res.status(201).json(await income.addLine(idParam(rq), income.paymentSchema.parse(rq.body)))));
r.post('/finance/income/units/:id/status', asyncHandler(async (rq, res) => res.json(await income.setSupportStatus(idParam(rq), income.statusSchema.parse(rq.body).status))));
r.post('/finance/income/units/:id/cancel', asyncHandler(async (rq, res) => res.json(await income.cancelUnit(idParam(rq)))));
r.post('/finance/income/lines/:id/receive', asyncHandler(async (rq, res) => res.json(await income.receiveLine(idParam(rq), income.receiveSchema.parse(rq.body)))));
r.post('/finance/income/lines/:id/cancel', asyncHandler(async (rq, res) => res.json(await income.cancelLine(idParam(rq)))));

r.get('/finance/members/:id/received', asyncHandler(async (rq, res) => res.json(await expenses.memberReceived(idParam(rq)))));
r.get('/finance/files/:id/download', asyncHandler(async (rq, res) => download(res, await expenses.readFinanceFile(idParam(rq)))));

r.get('/finance/vendors/:id/expenses', asyncHandler(async (rq, res) => res.json(await expenses.vendorLedger(idParam(rq)))));
r.get('/finance/workshops/:id', asyncHandler(async (rq, res) => res.json(await expenses.workshopFinance(idParam(rq)))));
r.put('/finance/workshops/:id/facilitators', asyncHandler(async (rq, res) => res.json(await expenses.setFacilitators(idParam(rq), expenses.facilitatorsSchema.parse(rq.body)))));
// בכרטיס פעילות: גם רכז הפעילות הספציפי רואה את ההוצאות שלה
r.get('/workshops/:id/expenses', asyncHandler(async (rq, res) => res.json(await expenses.activityExpenses(idParam(rq)))));

// ----- הגדרות -----
r.post('/finance/bodies', asyncHandler(async (rq, res) => res.status(201).json(await settings.createBody(settings.bodySchema.parse(rq.body)))));
r.put('/finance/bodies/:id', asyncHandler(async (rq, res) => res.json(await settings.updateBody(idParam(rq), settings.bodySchema.parse(rq.body)))));
r.post('/finance/subcategories', asyncHandler(async (rq, res) => res.status(201).json(await settings.createSubcategory(settings.subcategorySchema.parse(rq.body)))));
r.put('/finance/subcategories/:id', asyncHandler(async (rq, res) => res.json(await settings.updateSubcategory(idParam(rq), settings.subcategoryUpdateSchema.parse(rq.body)))));
r.delete('/finance/subcategories/:id', asyncHandler(async (rq, res) => res.json(await settings.deleteSubcategory(idParam(rq)))));
r.get('/finance/recurring', asyncHandler(async (_rq, res) => res.json(await settings.listRecurring())));
r.post('/finance/recurring', asyncHandler(async (rq, res) => res.status(201).json(await settings.createRecurring(settings.recurringSchema.parse(rq.body)))));
r.put('/finance/recurring/:id', asyncHandler(async (rq, res) => res.json(await settings.updateRecurring(idParam(rq), settings.recurringSchema.parse(rq.body)))));
r.post('/finance/recurring-generate', asyncHandler(async (rq, res) => res.json(await settings.generateYear(z.object({ year: z.number().int().min(2020).max(2100) }).parse(rq.body).year))));
