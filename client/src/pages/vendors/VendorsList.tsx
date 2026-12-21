import { useQuery } from '@tanstack/react-query';
import { Plus, Tags } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, Input, PageHeader, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { VendorBadges, VendorEditor, VendorKind, VendorMeta, VendorSummary } from './vendorShared';

export default function VendorsList() {
  const nav = useNavigate();
  const { readOnly } = useEditState();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({ q: '', kind: params.get('kind') ?? '', domainId: '', flag: '' });
  const requested = params.get('new') as VendorKind | null;
  const [creating, setCreating] = useState(false);
  const [domainsOpen, setDomainsOpen] = useState(false);
  const q = useQuery({
    queryKey: ['vendors', filters],
    queryFn: () => api.get<{ meta: VendorMeta; items: VendorSummary[] }>('/vendors', filters),
    placeholderData: (previous) => previous,
  });
  const set = (k: keyof typeof filters, v: string) => setFilters((p) => ({ ...p, [k]: v }));
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const { meta, items } = q.data;

  const columns: Column<VendorSummary>[] = [
    { key: 'name', header: 'שם', cell: (v) => <Link className="font-medium text-teal-700 hover:underline" to={`/vendors/${v.id}`}>{v.name}</Link> },
    { key: 'kind', header: 'סוג', cell: (v) => meta.kinds[v.kind] },
    { key: 'domain', header: 'תחום', cell: (v) => v.domainName ?? '—' },
    { key: 'description', header: 'תיאור', cell: (v) => <span className="line-clamp-1 max-w-xs">{v.description ?? '—'}</span> },
    { key: 'count', header: 'מטפלים', cell: (v) => (v.kind === 'MULTI_THERAPIST' ? v.therapistCount : '—') },
    { key: 'marks', header: 'סימונים', cell: (v) => <VendorBadges v={v} /> },
  ];

  const close = () => {
    setCreating(false);
    if (requested) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="ספקים"
        breadcrumbs={[{ label: 'ספקים' }]}
        subtitle={meta.fullAccess ? undefined : 'מוצגים ספקים מתחום הטיפול בלבד'}
        actions={<>
          {can('vendors', 3) && <Button onClick={() => setDomainsOpen(true)}><Tags className="size-4" aria-hidden /> תחומים</Button>}
          {!readOnly && <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> ספק חדש</Button>}
        </>}
      />
      <Card>
        <div className="grid gap-2 border-b border-slate-200 p-3 md:grid-cols-4">
          <Input type="search" aria-label="חיפוש ספק" placeholder="חיפוש לפי שם, איש קשר או מטפל" value={filters.q} onChange={(e) => set('q', e.target.value)} />
          <Select aria-label="סינון לפי סוג" value={filters.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value="">כל הסוגים</option>
            {Object.entries(meta.kinds).filter(([k]) => meta.fullAccess || k !== 'REGULAR').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          {meta.fullAccess && (
            <>
              <Select aria-label="סינון לפי תחום" value={filters.domainId} onChange={(e) => set('domainId', e.target.value)}>
                <option value="">כל התחומים</option>
                {meta.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
              <Select aria-label="סינון לפי דגל" value={filters.flag} onChange={(e) => set('flag', e.target.value)}>
                <option value="">עם ובלי דגלים</option>
                <option value="red">עם דגל אדום</option>
                <option value="black">עם דגל שחור</option>
              </Select>
            </>
          )}
        </div>
        <DataTable caption="ספקים" columns={columns} rows={items} rowKey={(v) => v.id} empty={<EmptyState title="לא נמצאו ספקים" />} />
      </Card>
      {(creating || (!!requested && !readOnly)) && (
        <VendorEditor meta={meta} current={null} initialKind={requested ?? undefined} onClose={close} onSaved={(v) => { setCreating(false); nav(`/vendors/${v.id}`); }} />
      )}
      {domainsOpen && <DomainsDialog meta={meta} onClose={() => setDomainsOpen(false)} />}
    </>
  );
}

/** רשימת התחומים מנוהלת כאן. תחום לא נמחק, אלא מוסתר מבחירה */
function DomainsDialog({ meta, onClose }: { meta: VendorMeta; onClose: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const add = useAction(() => api.post('/vendor-domains', { name }), {
    success: 'התחום נוסף', silentCodes: ['VALIDATION'], onSuccess: () => { setName(''); setError(''); }, onError: (e: ApiError) => setError(e.fields.name ?? e.message),
  });
  const toggle = useAction((d: VendorMeta['domains'][number]) => api.put(`/vendor-domains/${d.id}`, { name: d.name, active: !d.active }), { success: 'התחום עודכן' });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="תחומים לספקים" description='התחום "טיפול" קבוע, ומשויך אוטומטית למטפלים.' footer={<Button onClick={onClose}>סגירה</Button>}>
      <div className="space-y-3">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
          <Field label="תחום חדש" error={error} className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Button type="submit" variant="primary" loading={add.isPending}>הוספה</Button>
        </form>
        {!meta.domains.length && <p className="text-sm text-slate-500">עדיין אין תחומים.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {meta.domains.map((d) => (
            <li key={d.id} className="flex items-center justify-between py-2">
              <span>{d.name}</span>
              <Checkbox label="פעיל" checked={d.active} onChange={() => toggle.mutate(d)} />
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
