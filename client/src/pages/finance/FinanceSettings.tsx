import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Select, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtMoney, todayStr } from '../../lib/format';
import { SubcategoryOptions, useFieldErrors } from './ExpenseDialogs';
import { FinanceMeta, fmtMonthKey } from './financeShared';

interface Recurring {
  id: number; subcategoryId: number; subcategoryName: string; description: string | null; vendorId: number | null; payeeName: string; bodyId: number | null;
  method: string | null; amount: number | null; everyMonths: 1 | 2; startMonth: string; dayOfMonth: number; active: boolean;
}

export function RecurringTab({ meta }: { meta: FinanceMeta }) {
  const q = useQuery({ queryKey: ['finance-recurring'], queryFn: () => api.get<Recurring[]>('/finance/recurring') });
  const [editing, setEditing] = useState<Recurring | 'new' | null>(null);
  const year = Number(todayStr().slice(0, 4));
  const generate = useAction((y: number) => api.post<{ created: number }>('/finance/recurring-generate', { year: y }), { success: (r) => (r.created ? `נוצרו ${r.created} שורות. הן ממתינות למעבר בלשונית "לטיפול"` : 'אין שורות חדשות ליצור') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const columns: Column<Recurring>[] = [
    { key: 'sub', header: 'תת קטגוריה', cell: (r) => r.subcategoryName },
    { key: 'payee', header: 'מקבל התשלום', cell: (r) => r.payeeName },
    { key: 'amount', header: 'סכום', cell: (r) => (r.amount === null ? 'משתנה' : fmtMoney(r.amount)) },
    { key: 'freq', header: 'תדירות', cell: (r) => (r.everyMonths === 1 ? 'כל חודש' : 'אחת לחודשיים') },
    { key: 'from', header: 'מחודש', cell: (r) => `${fmtMonthKey(r.startMonth)}, ב-${r.dayOfMonth} לחודש` },
    { key: 'active', header: 'סטטוס', cell: (r) => (r.active ? <Badge tone="green">פעילה</Badge> : <Badge>לא פעילה</Badge>) },
    { key: 'a', header: 'פעולה', cell: (r) => <Button size="sm" onClick={() => setEditing(r)}><Pencil className="size-3.5" aria-hidden /> עריכה</Button> },
  ];
  return (
    <div className="space-y-3">
      <InlineAlert tone="blue">היצירה מוסיפה שורות מהחודש הנוכחי עד סוף השנה. כל שורה מחכה למעבר ולאישור, ושינוי כאן לא משנה שורות שכבר נוצרו.</InlineAlert>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> הוצאה קבועה חדשה</Button>
        {[year, year + 1].map((y) => <Button key={y} loading={generate.isPending && generate.variables === y} onClick={() => generate.mutate(y)}>יצירת השורות ל-{y}</Button>)}
      </div>
      <Card><DataTable caption="הוצאות קבועות" columns={columns} rows={q.data} rowKey={(r) => r.id} empty={<EmptyState title="לא הוגדרו הוצאות קבועות" />} /></Card>
      {editing && <RecurringEditor meta={meta} current={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RecurringEditor({ meta, current, onClose }: { meta: FinanceMeta; current: Recurring | null; onClose: () => void }) {
  const [f, setF] = useState({
    subcategoryId: current ? String(current.subcategoryId) : '', vendorId: current?.vendorId ? String(current.vendorId) : '', payeeName: current && !current.vendorId ? current.payeeName : '',
    amount: current?.amount != null ? String(current.amount) : '', everyMonths: String(current?.everyMonths ?? 1), startMonth: current?.startMonth ?? todayStr().slice(0, 7),
    dayOfMonth: String(current?.dayOfMonth ?? 18), bodyId: current?.bodyId ? String(current.bodyId) : '', method: current?.method ?? '', description: current?.description ?? '', active: current?.active ?? true,
  });
  const { errors, handlers } = useFieldErrors();
  const save = useAction(
    () => {
      const body = {
        ...f, subcategoryId: f.subcategoryId ? Number(f.subcategoryId) : undefined, vendorId: f.vendorId ? Number(f.vendorId) : null, bodyId: f.bodyId ? Number(f.bodyId) : null,
        everyMonths: Number(f.everyMonths), dayOfMonth: Number(f.dayOfMonth),
      };
      return current ? api.put(`/finance/recurring/${current.id}`, body) : api.post('/finance/recurring', body);
    },
    { success: 'נשמר', onSuccess: onClose, ...handlers },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={current ? 'עריכת הוצאה קבועה' : 'הוצאה קבועה חדשה'} footer={<><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="תת קטגוריה" required error={errors.subcategoryId}><Select value={f.subcategoryId} onChange={(e) => setF({ ...f, subcategoryId: e.target.value })}><SubcategoryOptions items={meta.subcategories} categories={meta.categories} only={['GENERAL']} /></Select></Field>
        <Field label="ספק (רשות)" error={errors.vendorId}><Select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">בלי כרטיס ספק</option>{meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
        {!f.vendorId && <Field label="מקבל התשלום" required error={errors.payeeName}><Input value={f.payeeName} onChange={(e) => setF({ ...f, payeeName: e.target.value })} /></Field>}
        <Field label="סכום (ריק = משתנה)" error={errors.amount}><Input ltr type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="תדירות"><Select value={f.everyMonths} onChange={(e) => setF({ ...f, everyMonths: e.target.value })}><option value="1">כל חודש</option><option value="2">אחת לחודשיים</option></Select></Field>
        <Field label="חודש ראשון" error={errors.startMonth}><Input type="month" value={f.startMonth} onChange={(e) => setF({ ...f, startMonth: e.target.value })} /></Field>
        <Field label="יום בחודש (1 עד 28)" error={errors.dayOfMonth}><Input ltr type="number" min={1} max={28} value={f.dayOfMonth} onChange={(e) => setF({ ...f, dayOfMonth: e.target.value })} /></Field>
        <Field label="גוף פיננסי" error={errors.bodyId}><Select value={f.bodyId} onChange={(e) => setF({ ...f, bodyId: e.target.value })}><option value="">לא נבחר</option>{meta.bodies.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="אופן תשלום"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="">לא נבחר</option>{Object.entries(meta.methods).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="תיאור"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex items-center"><Checkbox label="פעילה" checked={f.active} onChange={(v) => setF({ ...f, active: v })} /></div>
      </div>
    </Dialog>
  );
}

export function SettingsTab({ meta }: { meta: FinanceMeta }) {
  const [body, setBody] = useState('');
  const [sub, setSub] = useState({ category: 'GENERAL', name: '' });
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const bodyErrors = useFieldErrors();
  const subErrors = useFieldErrors();
  const addBody = useAction(() => api.post('/finance/bodies', { name: body }), { success: 'נוסף', onSuccess: () => setBody(''), ...bodyErrors.handlers });
  const toggleBody = useAction((b: FinanceMeta['bodies'][number]) => api.put(`/finance/bodies/${b.id}`, { name: b.name, active: !b.active }), { success: 'עודכן' });
  const addSub = useAction(() => api.post('/finance/subcategories', sub), { success: 'נוסף', onSuccess: () => setSub((p) => ({ ...p, name: '' })), ...subErrors.handlers });
  const updateSub = useAction((x: FinanceMeta['subcategories'][number]) => api.put(`/finance/subcategories/${x.id}`, { name: x.name, groupName: x.groupName, active: x.active }), { success: 'עודכן', onSuccess: () => setRenaming(null) });
  const removeSub = useAction((id: number) => api.del(`/finance/subcategories/${id}`), { success: 'נמחקה' });

  return (
    <div className="space-y-3">
      <Card className="space-y-3 p-4 text-sm">
        <h2 className="text-base font-semibold">גופים פיננסיים</h2>
        <ul className="divide-y divide-slate-100">
          {meta.bodies.map((b) => <li key={b.id} className="flex items-center justify-between py-2"><span>{b.name}</span><Checkbox label="פעיל" checked={b.active} onChange={() => toggleBody.mutate(b)} /></li>)}
        </ul>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); addBody.mutate(undefined); }}>
          <Field label="גוף חדש" error={bodyErrors.errors.name} className="max-w-xs flex-1"><Input value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <Button type="submit" loading={addBody.isPending}>הוספה</Button>
        </form>
      </Card>
      <Card className="space-y-3 p-4 text-sm">
        <h2 className="text-base font-semibold">תתי קטגוריות</h2>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); addSub.mutate(undefined); }}>
          <Field label="קטגוריה"><Select value={sub.category} onChange={(e) => setSub({ ...sub, category: e.target.value })}>{Object.entries(meta.categories).filter(([k]) => k !== 'TREATMENT').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="שם תת הקטגוריה" error={subErrors.errors.name} className="max-w-xs flex-1"><Input value={sub.name} onChange={(e) => setSub({ ...sub, name: e.target.value })} /></Field>
          <Button type="submit" loading={addSub.isPending}>הוספה</Button>
        </form>
        {Object.entries(meta.categories).map(([k, label]) => (
          <details key={k}>
            <summary className="cursor-pointer py-1 font-medium">{label} ({meta.subcategories.filter((s) => s.category === k).length})</summary>
            <ul className="divide-y divide-slate-100 ps-4">
              {meta.subcategories.filter((s) => s.category === k).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span>{s.groupName ? `${s.groupName}: ` : ''}{s.name} {!s.active && <Badge>לא פעילה</Badge>}</span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setRenaming({ id: s.id, name: s.name })}>שינוי שם</Button>
                    {!s.system && <Button size="sm" variant="ghost" onClick={() => updateSub.mutate({ ...s, active: !s.active })}>{s.active ? 'כיבוי' : 'הפעלה'}</Button>}
                    {!s.system && <Button size="sm" variant="ghost" aria-label={`מחיקת ${s.name}`} onClick={() => removeSub.mutate(s.id)}><Trash2 className="size-4" aria-hidden /></Button>}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ))}
        <p className="text-slate-500">מחיקה אפשרית רק לתת קטגוריה שאין לה שורות.</p>
      </Card>
      {renaming && (
        <Dialog open onOpenChange={(o) => !o && setRenaming(null)} title="שינוי שם" footer={<><Button variant="primary" loading={updateSub.isPending} onClick={() => updateSub.mutate({ ...meta.subcategories.find((s) => s.id === renaming.id)!, name: renaming.name })}>שמירה</Button><Button onClick={() => setRenaming(null)}>ביטול</Button></>}>
          <Field label="שם"><Input value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} /></Field>
        </Dialog>
      )}
    </div>
  );
}
