import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Button, Card, ErrorBlock, Field, InlineAlert, Input, Select, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtMoney } from '../../lib/format';
import { useFieldErrors } from './ExpenseDialogs';
import { ExpenseLine, ExpenseTable, FinanceMeta } from './financeShared';

interface Data { items: ExpenseLine[]; total: number; sessions: { id: number }[]; facilitators: { vendorId: number; vendorName: string; sessionRate: number | null; paymentMethod: string | null }[] }
const METHOD: Record<string, string> = { PER_SESSION: 'תשלום פר מפגש', GLOBAL: 'תשלום גלובלי' };

/** לשונית הכספים בכרטיס פעילות: ההוצאות, והמרצים מרשימת הספקים */
export default function WorkshopFinanceTab({ workshopId }: { workshopId: number }) {
  const { can, me } = useAuth();
  const finance = can('finance', 1);
  const allowed = finance || me?.user?.role === 'PROGRAM_COORDINATOR';
  const q = useQuery({ queryKey: ['workshop-finance', workshopId], queryFn: () => api.get<Data>(`/workshops/${workshopId}/expenses`), enabled: allowed });
  const order = can('orders', 2) && <p><Link className="text-teal-700 underline" to={`/expense-orders?workshop=${workshopId}`}>הזמנת הוצאה לפעילות הזאת</Link></p>;
  if (!allowed) return <Card className="space-y-2 p-4 text-sm"><InlineAlert>פרטי הכספים של הפעילות מוצגים למנהלי הכספים ולרכז הפעילות.</InlineAlert>{order}</Card>;
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-3">
      <Card className="space-y-2 p-4 text-sm">
        <h2 className="text-base font-semibold">מרצים ומנחים מרשימת הספקים</h2>
        {!q.data.facilitators.length && <p className="text-slate-500">לא נבחרו.</p>}
        <ul>{q.data.facilitators.map((f) => <li key={f.vendorId}>{finance ? <Link className="text-teal-700 underline" to={`/vendors/${f.vendorId}`}>{f.vendorName}</Link> : f.vendorName}{f.sessionRate !== null ? ` · ${fmtMoney(f.sessionRate)}${f.paymentMethod === 'GLOBAL' ? ' (גלובלי)' : ' למפגש'}` : ''}{f.paymentMethod ? ` · ${METHOD[f.paymentMethod]}` : ''}</li>)}</ul>
        {finance && <FacilitatorEditor key={JSON.stringify(q.data.facilitators)} workshopId={workshopId} current={q.data.facilitators} />}
      </Card>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3 text-sm">
          <h2 className="text-base font-semibold">הוצאות הפעילות · {fmtMoney(q.data.total)}</h2>
          {order}
        </div>
        <ExpenseTable caption="הוצאות הפעילות" lines={q.data.items.filter((i) => i.status !== 'CANCELLED')} hide={['workshop']} links={finance} empty="עדיין אין הוצאות לפעילות" />
      </Card>
    </div>
  );
}

function FacilitatorEditor({ workshopId, current }: { workshopId: number; current: Data['facilitators'] }) {
  const meta = useQuery({ queryKey: ['finance-meta'], queryFn: () => api.get<FinanceMeta>('/finance/meta') });
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(current.map((f) => ({ vendorId: String(f.vendorId), sessionRate: f.sessionRate === null ? '' : String(f.sessionRate), paymentMethod: f.paymentMethod ?? '' })));
  const { errors, handlers } = useFieldErrors();
  const save = useAction(
    () => api.put(`/finance/workshops/${workshopId}/facilitators`, { facilitators: rows.filter((r) => r.vendorId).map((r) => ({ vendorId: Number(r.vendorId), sessionRate: r.sessionRate, paymentMethod: r.paymentMethod })) }),
    { success: 'המרצים נשמרו', onSuccess: () => setOpen(false), ...handlers },
  );
  if (!open) return <Button size="sm" onClick={() => { setOpen(true); if (!rows.length) setRows([{ vendorId: '', sessionRate: '', paymentMethod: '' }]); }}>עריכה</Button>;
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <Field label="ספק"><Select value={r.vendorId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, vendorId: e.target.value } : x)))}><option value="">בחרו</option>{meta.data?.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
          <Field label="שיטת תשלום (בסדנה מרובת מפגשים)"><Select value={r.paymentMethod} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, paymentMethod: e.target.value } : x)))}><option value="">לא נקבעה</option>{Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="מחיר (ש״ח)"><Input ltr type="number" min={0} value={r.sessionRate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, sessionRate: e.target.value } : x)))} /></Field>
          <Button variant="ghost" aria-label="הסרת מרצה" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
        </div>
      ))}
      {errors.facilitators && <p role="alert" className="text-red-700">{errors.facilitators}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => setRows([...rows, { vendorId: '', sessionRate: '', paymentMethod: '' }])}><Plus className="size-4" aria-hidden /> מרצה נוסף</Button>
        <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
        <Button size="sm" onClick={() => setOpen(false)}>ביטול</Button>
      </div>
    </div>
  );
}
