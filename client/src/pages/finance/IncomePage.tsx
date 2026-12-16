import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea, Tone } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney, todayStr } from '../../lib/format';
import type { FinanceMeta } from './financeShared';

interface Line { id: number; date: string; amount: number; receivedDate: string | null; status: 'FUTURE' | 'AWAITING_CONFIRM' | 'RECEIVED' | 'CANCELLED'; bodyName: string | null; method: string | null; receipt: string | null }
interface Unit {
  workshopName: string | null;
  id: number; kind: string; kindLabel: string; title: string; description: string | null; amount: number; fundName: string | null; partyName: string | null; vendorName: string | null;
  status: string | null; statusLabel: string | null; startDate: string | null; endDate: string | null; cancelled: boolean; received: number; lines: Line[];
}
interface Overview {
  units: Unit[]; funds: { id: number; name: string }[]; parties: { id: number; name: string; role: 'DONOR' | 'SUPPORTER' }[];
  kinds: Record<string, string>; supportStatuses: Record<string, string>; methods: Record<string, string>;
}
type Row = Line & { unit: Unit };

const LINE: Record<Line['status'], [string, Tone]> = { FUTURE: ['עתידית', 'gray'], AWAITING_CONFIRM: ['ממתינה לאישור שהתקבלה', 'amber'], RECEIVED: ['התקבלה', 'green'], CANCELLED: ['בוטלה', 'red'] };
const IN_VALUE = ['BARTER', 'IN_KIND', 'IN_KIND_DONATION'];
const from = (u: Unit) => u.fundName ?? u.partyName ?? u.vendorName ?? '—';

/** הכנסות: תמיכות, תרומות, ברטרים ושווי כסף. כל יחידת הכנסה מקושרת לשורות הכנסה */
export default function IncomePage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'lines';
  const canEdit = useCan('finance');
  const q = useQuery({ queryKey: ['finance-income'], queryFn: () => api.get<Overview>('/finance/income') });
  const meta = useQuery({ queryKey: ['finance-meta'], queryFn: () => api.get<FinanceMeta>('/finance/meta') });
  const [adding, setAdding] = useState(false);
  const [receiving, setReceiving] = useState<Row | null>(null);
  const [paying, setPaying] = useState<Unit | null>(null);
  const cancelLine = useAction((id: number) => api.post(`/finance/income/lines/${id}/cancel`), { success: 'השורה בוטלה' });
  const cancelUnit = useAction((id: number) => api.post(`/finance/income/units/${id}/cancel`), { success: 'הכרטיס בוטל' });
  const setStatus = useAction((v: { id: number; status: string }) => api.post(`/finance/income/units/${v.id}/status`, { status: v.status }), { success: 'הסטטוס עודכן' });
  if (q.isLoading || meta.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (meta.error || !meta.data) return <ErrorBlock error={meta.error} onRetry={() => meta.refetch()} />;
  const data = q.data;
  const rows: Row[] = data.units.flatMap((u) => u.lines.map((l) => ({ ...l, unit: u }))).sort((a, b) => b.date.localeCompare(a.date));

  const units = (kinds: string[], empty: string) => (
    <Card>
      <DataTable caption={empty} rows={data.units.filter((u) => kinds.includes(u.kind))} rowKey={(u) => u.id} empty={<EmptyState title={empty} />} columns={[
        { key: 't', header: 'שם', cell: (u: Unit) => <span><span className="font-medium">{u.title}</span>{u.description ? <span className="block text-xs text-slate-600">{u.description}</span> : null}</span> },
        { key: 'k', header: 'סוג', cell: (u: Unit) => u.kindLabel },
        { key: 'f', header: 'ממי', cell: (u: Unit) => from(u) },
        ...(kinds.includes('DONATION') ? [{ key: 'w', header: 'צבועה לפעילות', cell: (u: Unit) => u.workshopName ?? '—' }] : []),
        { key: 'a', header: 'סכום או שווי', cell: (u: Unit) => fmtMoney(u.amount) },
        { key: 'r', header: 'התקבל', cell: (u: Unit) => fmtMoney(u.received) },
        ...(kinds.includes('SUPPORT') ? [{ key: 's', header: 'סטטוס', cell: (u: Unit) => (
          <Select aria-label={`סטטוס התמיכה ${u.title}`} className="w-44" value={u.status ?? ''} disabled={!canEdit || u.cancelled} onChange={(e) => setStatus.mutate({ id: u.id, status: e.target.value })}>
            {Object.entries(data.supportStatuses).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        ) }] : []),
        { key: 'x', header: 'פעולה', cell: (u: Unit) => (u.cancelled ? <Badge tone="red">בוטל</Badge> : (
          <span className="flex flex-wrap gap-2">
            {!IN_VALUE.includes(u.kind) && <Button size="sm" disabled={!canEdit} onClick={() => setPaying(u)}>תשלום נוסף</Button>}
            <Button size="sm" variant="ghost" disabled={!canEdit} onClick={() => { if (window.confirm(`לבטל את "${u.title}"? השורות נשמרות ומסומנות כמבוטלות.`)) cancelUnit.mutate(u.id); }}>ביטול</Button>
          </span>
        )) },
      ]} />
    </Card>
  );

  return (
    <>
      <PageHeader title="הכנסות" subtitle="מסמכים, דוחות לקרנות וניצול תמיכות עוד לא נבנו." breadcrumbs={[{ label: 'הכנסות' }]}
        actions={<Button variant="primary" disabled={!canEdit} onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> הכנסה חדשה</Button>} />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList tabs={[{ value: 'lines', label: 'שורות הכנסה' }, { value: 'supports', label: 'תמיכות' }, { value: 'donations', label: 'תרומות' }, { value: 'value', label: 'ברטרים ושווי כסף' }]} />
        <TabsContent value="lines">
          <Card>
            <DataTable caption="שורות הכנסה" rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין עדיין הכנסות" />} columns={[
              { key: 'd', header: 'תאריך', cell: (r: Row) => fmtDate(r.receivedDate ?? r.date) },
              { key: 't', header: 'הכנסה', cell: (r: Row) => <span><span className="font-medium">{r.unit.title}</span><span className="block text-xs text-slate-600">{r.unit.kindLabel}, {from(r.unit)}</span></span> },
              { key: 'a', header: 'סכום', cell: (r: Row) => fmtMoney(r.amount) },
              { key: 'm', header: 'אופן וגוף', cell: (r: Row) => [r.method ? data.methods[r.method] : null, r.bodyName, r.receipt ? `קבלה ${r.receipt}` : null].filter(Boolean).join(' · ') || '—' },
              { key: 's', header: 'סטטוס', cell: (r: Row) => <Badge tone={LINE[r.status][1]}>{LINE[r.status][0]}</Badge> },
              { key: 'x', header: 'פעולה', cell: (r: Row) => (r.status === 'FUTURE' || r.status === 'AWAITING_CONFIRM' ? (
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" disabled={!canEdit} onClick={() => setReceiving(r)}>התקבלה</Button>
                  <Button size="sm" variant="ghost" disabled={!canEdit} onClick={() => { if (window.confirm('לבטל את השורה?')) cancelLine.mutate(r.id); }}>ביטול</Button>
                </span>
              ) : null) },
            ]} />
          </Card>
        </TabsContent>
        <TabsContent value="supports">{units(['SUPPORT'], 'אין תמיכות')}</TabsContent>
        <TabsContent value="donations">{units(['DONATION', 'IN_KIND_DONATION'], 'אין תרומות')}</TabsContent>
        <TabsContent value="value">{units(['BARTER', 'IN_KIND'], 'אין ברטרים או שווי כסף')}</TabsContent>
      </Tabs>
      {adding && <NewIncome data={data} meta={meta.data} onClose={() => setAdding(false)} />}
      {receiving && <Receive row={receiving} data={data} meta={meta.data} onClose={() => setReceiving(null)} />}
      {paying && <Payment unit={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

/** טופס עם שגיאות לפי שדה */
function useForm(send: () => Promise<unknown>, success: string, onDone: () => void) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction(send, {
    success, silentCodes: ['VALIDATION'], onSuccess: onDone,
    onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }),
  });
  return { errors, action };
}

const Footer = ({ pending, onSave, onClose, label = 'שמירה' }: { pending: boolean; onSave: () => void; onClose: () => void; label?: string }) => (
  <><Button variant="primary" loading={pending} onClick={onSave}>{label}</Button><Button onClick={onClose} disabled={pending}>ביטול</Button></>
);

function NewIncome({ data, meta, onClose }: { data: Overview; meta: FinanceMeta; onClose: () => void }) {
  const [f, setF] = useState({ kind: 'DONATION', title: '', description: '', amount: '', fundId: '', partyId: '', vendorId: '', date: todayStr(), received: true, method: '', bodyId: '', receipt: '', subcategoryId: '', workshopId: '' });
  const [payments, setPayments] = useState([{ date: '', amount: '' }]);
  const [newName, setNewName] = useState('');
  const set = (k: keyof typeof f, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const support = f.kind === 'SUPPORT';
  const inValue = IN_VALUE.includes(f.kind);
  const needsVendor = f.kind === 'BARTER';
  const role = f.kind === 'IN_KIND' ? 'SUPPORTER' : 'DONOR';
  const id = (v: string) => (v ? Number(v) : null);
  const { errors, action } = useForm(() => api.post('/finance/income/units', {
    ...f, amount: f.amount, fundId: id(f.fundId), partyId: needsVendor || support ? null : id(f.partyId), vendorId: needsVendor ? id(f.vendorId) : null,
    bodyId: id(f.bodyId), subcategoryId: id(f.subcategoryId), workshopId: id(f.workshopId),
    payments: support ? payments.filter((p) => p.date && p.amount).map((p) => ({ date: p.date, amount: Number(p.amount) })) : undefined,
  }), 'ההכנסה נשמרה', onClose);
  const addName = useAction(
    () => (support ? api.post<{ id: number }>('/finance/income/funds', { name: newName }) : api.post<{ id: number }>('/finance/income/parties', { name: newName, role, type: 'PERSON' })),
    { success: 'נוסף', onSuccess: (r) => { set(support ? 'fundId' : 'partyId', String(r.id)); setNewName(''); } },
  );
  const sub = meta.subcategories.find((s) => String(s.id) === f.subcategoryId);
  const whoLabel = support ? 'קרן' : role === 'SUPPORTER' ? 'גורם תומך' : 'תורם';

  return (
    <Dialog open onOpenChange={(o) => !o && !action.isPending && onClose()} title="הכנסה חדשה" wide footer={<Footer pending={action.isPending} onSave={() => action.mutate(undefined)} onClose={onClose} />}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="סוג הכנסה" required><Select value={f.kind} onChange={(e) => set('kind', e.target.value)}>{Object.entries(data.kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label={inValue ? 'שווי כספי' : 'סכום'} required error={errors.amount}><Input type="number" min="0" value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
        </div>
        {needsVendor ? (
          <Field label="ספק" required error={errors.vendorId}><Select value={f.vendorId} onChange={(e) => set('vendorId', e.target.value)}><option value="">בחירה</option>{meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={whoLabel} required error={support ? errors.fundId : errors.partyId}>
              <Select value={support ? f.fundId : f.partyId} onChange={(e) => set(support ? 'fundId' : 'partyId', e.target.value)}>
                <option value="">בחירה</option>
                {(support ? data.funds : data.parties).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Field label={`או ${whoLabel} חדש`} className="flex-1"><Input value={newName} onChange={(e) => setNewName(e.target.value)} /></Field>
              <Button disabled={!newName.trim()} loading={addName.isPending} onClick={() => addName.mutate(undefined)}>הוספה</Button>
            </div>
          </div>
        )}
        <Field label="שם" required={support} error={errors.title} hint={support ? undefined : 'אם ריק: שם התורם או הספק'}><Input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="תיאור"><Textarea className="min-h-16" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        {support ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700">לוח תשלומים (רשות)</legend>
            {payments.map((p, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-2">
                <Input type="date" aria-label={`תאריך תשלום ${i + 1}`} value={p.date} onChange={(e) => setPayments(payments.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                <Input type="number" min="0" aria-label={`סכום תשלום ${i + 1}`} placeholder="סכום" value={p.amount} onChange={(e) => setPayments(payments.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              </div>
            ))}
            <Button size="sm" onClick={() => setPayments([...payments, { date: '', amount: '' }])}>תשלום נוסף</Button>
          </fieldset>
        ) : (
          <Field label={inValue ? 'מתי התקבל' : 'תאריך'} required error={errors.date}><Input type="date" className="max-w-56" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        )}
        {inValue && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="תת קטגוריה לשורת ההוצאה" required error={errors.subcategoryId}>
              <Select value={f.subcategoryId} onChange={(e) => set('subcategoryId', e.target.value)}>
                <option value="">בחירה</option>
                {meta.subcategories.filter((s) => s.active && ['GENERAL', 'ACTIVITY'].includes(s.category)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            {sub?.category === 'ACTIVITY' && (
              <Field label="פעילות" required error={errors.workshopId}><Select value={f.workshopId} onChange={(e) => set('workshopId', e.target.value)}><option value="">בחירה</option>{meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
            )}
          </div>
        )}
        {f.kind === 'DONATION' && (
          <>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={f.received} onChange={(e) => set('received', e.target.checked)} /> התרומה כבר התקבלה</label>
            {f.received && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="אופן תשלום"><Select value={f.method} onChange={(e) => set('method', e.target.value)}><option value="">לא צוין</option>{Object.entries(data.methods).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="גוף פיננסי"><Select value={f.bodyId} onChange={(e) => set('bodyId', e.target.value)}><option value="">לא צוין</option>{meta.bodies.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
                <Field label="מספר קבלה"><Input value={f.receipt} onChange={(e) => set('receipt', e.target.value)} /></Field>
              </div>
            )}
          </>
        )}
        {['DONATION', 'IN_KIND_DONATION'].includes(f.kind) && sub?.category !== 'ACTIVITY' && (
          <Field label="תרומה צבועה לפעילות (רשות)" hint="אם התרומה מיועדת לפעילות מסוימת" error={errors.workshopId}>
            <Select value={f.workshopId} onChange={(e) => set('workshopId', e.target.value)}>
              <option value="">לא צבועה</option>
              {meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
        )}
        {inValue && <InlineAlert tone="blue">לא זז כסף: נוצרות יחד שורת הכנסה ושורת הוצאה באותו שווי.</InlineAlert>}
        {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
      </div>
    </Dialog>
  );
}

function Receive({ row, data, meta, onClose }: { row: Row; data: Overview; meta: FinanceMeta; onClose: () => void }) {
  const [f, setF] = useState({ receivedDate: todayStr(), method: '', bodyId: '', receipt: '' });
  const { errors, action } = useForm(() => api.post(`/finance/income/lines/${row.id}/receive`, { ...f, bodyId: f.bodyId ? Number(f.bodyId) : null }), 'ההכנסה אושרה', onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && !action.isPending && onClose()} title={`${row.unit.title}: ${fmtMoney(row.amount)} התקבלו`}
      footer={<Footer label="אישור" pending={action.isPending} onSave={() => action.mutate(undefined)} onClose={onClose} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="תאריך קבלה" required error={errors.receivedDate}><Input type="date" value={f.receivedDate} onChange={(e) => setF({ ...f, receivedDate: e.target.value })} /></Field>
        <Field label="אופן תשלום"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="">לא צוין</option>{Object.entries(data.methods).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="גוף פיננסי" error={errors.bodyId}><Select value={f.bodyId} onChange={(e) => setF({ ...f, bodyId: e.target.value })}><option value="">לא צוין</option>{meta.bodies.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="מספר קבלה"><Input value={f.receipt} onChange={(e) => setF({ ...f, receipt: e.target.value })} /></Field>
      </div>
      {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
    </Dialog>
  );
}

function Payment({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const [f, setF] = useState({ date: todayStr(), amount: '' });
  const { errors, action } = useForm(() => api.post(`/finance/income/units/${unit.id}/lines`, f), 'התשלום נוסף', onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && !action.isPending && onClose()} title={`תשלום נוסף: ${unit.title}`} footer={<Footer pending={action.isPending} onSave={() => action.mutate(undefined)} onClose={onClose} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="תאריך צפוי" required error={errors.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="סכום" required error={errors.amount}><Input type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
      </div>
      {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
    </Dialog>
  );
}
