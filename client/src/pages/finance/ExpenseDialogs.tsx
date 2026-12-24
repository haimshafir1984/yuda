import { useState } from 'react';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Button, Dialog, Field, InlineAlert, Input, Select, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDate, fmtMoney, todayStr } from '../../lib/format';
import { ExpenseLine, FinanceFileLink, FinanceMeta, Order } from './financeShared';

const NO_BODY = ['BARTER', 'IN_KIND'];

export function useFieldErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  return { errors, setErrors, handlers: { silentCodes: ['VALIDATION'], onError: (e: ApiError) => setErrors(e.fields) } };
}

const SaveFooter = ({ onSave, onClose, loading, label = 'שמירה' }: { onSave: () => void; onClose: () => void; loading: boolean; label?: string }) => (
  <><Button variant="primary" loading={loading} onClick={onSave}>{label}</Button><Button onClick={onClose} disabled={loading}>ביטול</Button></>
);

function BodySelect({ meta, value, onChange, error, current }: { meta: FinanceMeta; value: string; onChange: (v: string) => void; error?: string; current?: number | null }) {
  return (
    <Field label="גוף פיננסי" error={error}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">לא נבחר</option>
        {meta.bodies.filter((b) => b.active || b.id === current).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </Select>
    </Field>
  );
}

function MethodSelect({ meta, value, onChange, error }: { meta: FinanceMeta; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Field label="אופן תשלום" error={error}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">לא נבחר</option>
        {Object.entries(meta.methods).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </Select>
    </Field>
  );
}

export function SubcategoryOptions({ items, categories, only }: { items: FinanceMeta['subcategories']; categories: Record<string, string>; only?: string[] }) {
  return (
    <>
      <option value="">בחרו</option>
      {Object.entries(categories).filter(([k]) => !only || only.includes(k)).map(([k, label]) => (
        <optgroup key={k} label={label}>
          {items.filter((s) => s.category === k && s.active).map((s) => <option key={s.id} value={s.id}>{s.groupName ? `${s.groupName}: ${s.name}` : s.name}</option>)}
        </optgroup>
      ))}
    </>
  );
}

/** הוצאה חדשה או עריכה. בשורת שכר מטפל משנים רק את פרטי התשלום */
export function ExpenseEditor({ meta, current, onClose, presetCycleId, presetSeriesId }: { meta: FinanceMeta; current: ExpenseLine | null; onClose: () => void; presetCycleId?: number; presetSeriesId?: number }) {
  const s = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [f, setF] = useState(() => ({
    subcategoryId: s(current?.subcategoryId), amount: s(current?.amount), month: current?.month ?? todayStr().slice(0, 7), dueDate: current?.dueDate ?? todayStr(),
    workshopId: s(current?.workshopId), sessionId: s(current?.sessionId), cycleId: s(current?.cycleId ?? presetCycleId), cycleKind: current?.cycleKind ?? '', cycleSessionId: s(current?.cycleSessionId), memberId: s(current?.memberId), volunteerAreaId: s(current?.volunteerAreaId),
    payeeType: current?.payeeType ?? 'VENDOR', vendorId: s(current?.vendorId), payeeName: current?.payeeType === 'STAFF' ? current.payeeName : '',
    ordererName: current?.ordererName ?? '', description: current?.description ?? '', bodyId: s(current?.bodyId), method: current?.method ?? '', payerName: current?.payerName ?? '', notes: current?.notes ?? '',
  }));
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const { errors, handlers } = useFieldErrors();
  const therapist = !!current?.fromTherapistReport;
  const category = meta.subcategories.find((x) => String(x.id) === f.subcategoryId)?.category;
  const workshop = meta.workshops.find((w) => String(w.id) === f.workshopId);
  const id = (v: string) => (v ? Number(v) : null);

  const save = useAction(
    () => {
      const body = therapist
        ? { dueDate: f.dueDate, bodyId: id(f.bodyId), method: f.method, notes: f.notes }
        : {
            ...f, subcategoryId: id(f.subcategoryId) ?? undefined, amount: f.amount, vendorId: f.payeeType === 'VENDOR' ? id(f.vendorId) : null, bodyId: id(f.bodyId),
            seriesId: presetSeriesId ?? current?.seriesId ?? null,
            workshopId: category === 'GENERAL' || f.cycleId || presetSeriesId || current?.seriesId ? null : id(f.workshopId), sessionId: category === 'GENERAL' || f.cycleId || presetSeriesId || current?.seriesId ? null : id(f.sessionId),
            cycleId: category === 'ACTIVITY' || category === 'GENERAL' ? id(f.cycleId) : null, cycleKind: f.cycleId ? f.cycleKind : '', cycleSessionId: f.cycleId && f.cycleKind === 'COHESION' ? id(f.cycleSessionId) : null,
            memberId: id(f.memberId), volunteerAreaId: category === 'ASSISTANCE' ? id(f.volunteerAreaId) : null,
          };
      return current ? api.put(`/finance/expenses/${current.id}`, body) : api.post('/finance/expenses', body);
    },
    { success: 'ההוצאה נשמרה', onSuccess: onClose, ...handlers },
  );

  const memberSelect = (label: string) => (
    <Field label={label} error={errors.memberId}>
      <Select value={f.memberId} onChange={(e) => set('memberId', e.target.value)}>
        <option value="">בחרו</option>
        {meta.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </Select>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={current ? 'עריכת שורת הוצאה' : 'הוצאה חדשה'} footer={<SaveFooter loading={save.isPending} onSave={() => save.mutate(undefined)} onClose={onClose} />}>
      <div className="grid gap-3 md:grid-cols-2">
        {therapist && <div className="md:col-span-2"><InlineAlert tone="blue">{current!.payeeName}, {fmtMoney(current!.amount)}. הסכום והשיוכים באים מדוח המטפל.</InlineAlert></div>}
        {!therapist && (
          <>
            <Field label="תת קטגוריה" required error={errors.subcategoryId}>
              <Select value={f.subcategoryId} onChange={(e) => set('subcategoryId', e.target.value)}><SubcategoryOptions items={meta.subcategories} categories={meta.categories} only={['GENERAL', 'ACTIVITY', 'ASSISTANCE']} /></Select>
            </Field>
            <Field label="סכום (ש״ח)" error={errors.amount} hint="אפשר להשאיר ריק ולהשלים אחר כך"><Input ltr type="number" min={0} step="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
            <Field label="שייך לחודש" error={errors.month}><Input type="month" value={f.month} onChange={(e) => set('month', e.target.value)} /></Field>
          </>
        )}
        <Field label="מועד תשלום" error={errors.dueDate}><Input type="date" value={f.dueDate} onChange={(e) => set('dueDate', e.target.value)} /></Field>
        {!therapist && !presetSeriesId && !current?.seriesId && (category === 'ACTIVITY' || category === 'GENERAL') && (
          <>
            <Field label="מחזור בתכנית מלגות (רשות)" error={errors.cycleId} hint="הוצאה של מחזור משויכת אליו ולא לפעילות">
              <Select value={f.cycleId} onChange={(e) => setF((p) => ({ ...p, cycleId: e.target.value, cycleKind: '', cycleSessionId: '', workshopId: e.target.value ? '' : p.workshopId }))}>
                <option value="">לא שייך למחזור</option>
                {meta.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            {f.cycleId && (
              <Field label="סוג ההוצאה במחזור" required error={errors.cycleKind}>
                <Select value={f.cycleKind} onChange={(e) => setF((p) => ({ ...p, cycleKind: e.target.value, cycleSessionId: '' }))}>
                  <option value="">בחרו</option><option value="COHESION">יום גיבוש</option><option value="REFRESHMENTS">כיבוד</option><option value="MISC">שונות (למשל ציוד)</option>
                </Select>
              </Field>
            )}
            {f.cycleId && f.cycleKind === 'COHESION' && (
              <Field label="יום הגיבוש" required error={errors.cycleSessionId}>
                <Select value={f.cycleSessionId} onChange={(e) => set('cycleSessionId', e.target.value)}>
                  <option value="">בחרו</option>
                  {(meta.cycles.find((c) => String(c.id) === f.cycleId)?.cohesionDays ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </Field>
            )}
          </>
        )}
        {!therapist && category && category !== 'GENERAL' && !f.cycleId && !presetSeriesId && !current?.seriesId && (
          <>
            <Field label={category === 'ACTIVITY' ? 'פעילות (חובה)' : 'פעילות (רשות)'} error={errors.workshopId}>
              <Select value={f.workshopId} onChange={(e) => setF((p) => ({ ...p, workshopId: e.target.value, sessionId: '' }))}>
                <option value="">בלי פעילות</option>
                {meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
            {workshop && workshop.sessions.length > 1 && (
              <Field label="מפגש (רשות)" error={errors.sessionId}>
                <Select value={f.sessionId} onChange={(e) => set('sessionId', e.target.value)}>
                  <option value="">כל הפעילות</option>
                  {workshop.sessions.map((x) => <option key={x.id} value={x.id}>{fmtDate(x.date)}</option>)}
                </Select>
              </Field>
            )}
          </>
        )}
        {!therapist && category === 'ASSISTANCE' && (
          <>
            {memberSelect('חבר (חובה)')}
            <Field label="תחום התנדבות (במלגה תמורת התנדבות)">
              <Select value={f.volunteerAreaId} onChange={(e) => set('volunteerAreaId', e.target.value)}><SubcategoryOptions items={meta.subcategories} categories={meta.categories} only={['GENERAL', 'ACTIVITY']} /></Select>
            </Field>
          </>
        )}
        {!therapist && (
          <>
            <Field label="מקבל התשלום">
              <Select value={f.payeeType} onChange={(e) => set('payeeType', e.target.value)}>
                <option value="VENDOR">ספק</option><option value="MEMBER">חבר</option><option value="STAFF">איש צוות / אחר</option>
              </Select>
            </Field>
            {f.payeeType === 'VENDOR' && (
              <Field label="ספק" error={errors.vendorId}>
                <Select value={f.vendorId} onChange={(e) => set('vendorId', e.target.value)}>
                  <option value="">בחרו</option>
                  {meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </Select>
              </Field>
            )}
            {f.payeeType === 'STAFF' && <Field label="שם מקבל התשלום" error={errors.payeeName}><Input value={f.payeeName} onChange={(e) => set('payeeName', e.target.value)} /></Field>}
            {f.payeeType === 'MEMBER' && category !== 'ASSISTANCE' && memberSelect('החבר שמקבל')}
          </>
        )}
        <BodySelect meta={meta} value={f.bodyId} onChange={(v) => set('bodyId', v)} error={errors.bodyId} current={current?.bodyId} />
        <MethodSelect meta={meta} value={f.method} onChange={(v) => set('method', v)} error={errors.method} />
        {!therapist && f.method === 'REIMBURSEMENT' && <Field label="שם המשלם"><Input value={f.payerName} onChange={(e) => set('payerName', e.target.value)} /></Field>}
        {!therapist && <Field label="תיאור" className="md:col-span-2"><Input value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>}
        <Field label="הערות" className="md:col-span-2"><Textarea className="!min-h-16" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        {current && (
          <div className="space-y-1 md:col-span-2">
            <p className="text-sm font-medium text-slate-700">חשבוניות</p>
            {!current.files.length && <p className="text-sm text-slate-500">לא צורפו קבצים.</p>}
            <ul className="text-sm">{current.files.map((x) => <li key={x.id}><FinanceFileLink file={x} /></li>)}</ul>
            <UploadButton<FileInfo> path={`/finance/expenses/${current.id}/files`} label="צירוף חשבונית" onDone={() => { onClose(); }} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function PayDialog({ meta, line, onClose }: { meta: FinanceMeta; line: ExpenseLine; onClose: () => void }) {
  const [f, setF] = useState({ paidDate: todayStr(), bodyId: line.bodyId ? String(line.bodyId) : '', method: line.method ?? '', checkNumber: '' });
  const { errors, handlers } = useFieldErrors();
  const pay = useAction(() => api.post(`/finance/expenses/${line.id}/pay`, { ...f, bodyId: f.bodyId ? Number(f.bodyId) : null }), { success: 'סומן כשולם', onSuccess: onClose, ...handlers });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="סימון כשולם" description={`${line.payeeName}, ${fmtMoney(line.amount)}`} footer={<SaveFooter label="סמן כשולם" loading={pay.isPending} onSave={() => pay.mutate(undefined)} onClose={onClose} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="תאריך התשלום בפועל" error={errors.paidDate}><Input type="date" value={f.paidDate} onChange={(e) => setF({ ...f, paidDate: e.target.value })} /></Field>
        <MethodSelect meta={meta} value={f.method} onChange={(v) => setF({ ...f, method: v })} error={errors.method} />
        {!NO_BODY.includes(f.method) && <BodySelect meta={meta} value={f.bodyId} onChange={(v) => setF({ ...f, bodyId: v })} error={errors.bodyId} current={line.bodyId} />}
        <Field label="מספר שיק (רשות)"><Input ltr value={f.checkNumber} onChange={(e) => setF({ ...f, checkNumber: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

export function ReasonDialog({ title, description, url, confirm, onClose }: { title: string; description: string; url: string; confirm: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const { errors, handlers } = useFieldErrors();
  const send = useAction(() => api.post(url, { reason }), { success: 'בוצע', onSuccess: onClose, ...handlers });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title} description={description} footer={<SaveFooter label={confirm} loading={send.isPending} onSave={() => send.mutate(undefined)} onClose={onClose} />}>
      <Field label="סיבה" required error={errors.reason}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Dialog>
  );
}

export function ApproveDialog({ meta, order, onClose }: { meta: FinanceMeta; order: Order; onClose: () => void }) {
  const usesVendor = order.kind === 'VENDOR_ACTIVITY' || order.kind === 'GENERAL';
  const [f, setF] = useState({ bodyId: '', vendorId: order.vendorId ? String(order.vendorId) : '', method: order.kind === 'REIMBURSEMENT' ? 'CHECK' : '', dueDate: '' });
  const { errors, handlers } = useFieldErrors();
  const approve = useAction(
    () => api.post(`/finance/orders/${order.id}/approve`, { bodyId: f.bodyId ? Number(f.bodyId) : null, vendorId: f.vendorId ? Number(f.vendorId) : null, method: f.method, dueDate: f.dueDate }),
    { success: 'ההזמנה אושרה ונוצרו שורות הוצאה', onSuccess: onClose, ...handlers },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="אישור הזמנה" description={`${order.kindLabel}, ${fmtMoney(order.total)}, הוזמן על ידי ${order.ordererName}`} footer={<SaveFooter label="אישור" loading={approve.isPending} onSave={() => approve.mutate(undefined)} onClose={onClose} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        {usesVendor && order.newVendor && (
          <div className="sm:col-span-2">
            <InlineAlert>ספק חדש: {order.newVendor.name}{order.newVendor.contactName ? `, ${order.newVendor.contactName}` : ''}{order.newVendor.phone ? `, ${order.newVendor.phone}` : ''}. לפני האישור פותחים לו כרטיס באזור הספקים, ובוחרים אותו כאן.</InlineAlert>
          </div>
        )}
        {usesVendor && (
          <Field label="ספק" error={errors.vendorId}>
            <Select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
              <option value="">בחרו</option>
              {meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </Field>
        )}
        <BodySelect meta={meta} value={f.bodyId} onChange={(v) => setF({ ...f, bodyId: v })} error={errors.bodyId} />
        <MethodSelect meta={meta} value={f.method} onChange={(v) => setF({ ...f, method: v })} error={errors.method} />
        <Field label="מועד תשלום (רשות)" error={errors.dueDate} hint="ריק = לפי הכלל: לספקים ב-18 בחודש שאחרי"><Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
