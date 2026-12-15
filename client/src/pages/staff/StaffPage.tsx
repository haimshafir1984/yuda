import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format';

interface StaffRow { id: number; name: string; active: boolean; phone: string | null; email: string | null; roles: { key: string; label: string }[]; memberId: number | null }
interface OrderRow { id: number; kind: string; status: string; details: string | null; createdAt: string; amount: number }
interface StaffCard extends StaffRow { notes: string | null; member: { id: number; name: string } | null; files: FileInfo[]; ordersPlaced: OrderRow[]; refunds: OrderRow[] }
const orderStatus: Record<string, string> = { PENDING: 'ממתינה', APPROVED: 'אושרה', REJECTED: 'נדחתה' };

function OrdersTable({ rows, caption }: { rows: OrderRow[]; caption: string }) {
  const cols: Column<OrderRow>[] = [
    { key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.createdAt.slice(0, 10)) },
    { key: 't', header: 'פירוט', cell: (r) => r.details ?? '' },
    { key: 'a', header: 'סכום', cell: (r) => fmtMoney(r.amount) },
    { key: 's', header: 'סטטוס', cell: (r) => orderStatus[r.status] ?? r.status },
  ];
  return <DataTable caption={caption} columns={cols} rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין רשומות" text="" />} />;
}

function CardDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['staff', id], queryFn: () => api.get<StaffCard>(`/staff/${id}`) });
  const [form, setForm] = useState<{ phone: string; notes: string; member: PickedMember | null } | null>(null);
  const c = q.data;
  const f = form ?? (c ? { phone: c.phone ?? '', notes: c.notes ?? '', member: c.member ? ({ id: c.member.id, name: c.member.name } as unknown as PickedMember) : null } : null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['staff'] }); };
  const save = useAction(() => api.put(`/staff/${id}`, { phone: f!.phone, notes: f!.notes, memberId: f!.member?.id ?? null }), { success: 'נשמר', onSuccess: () => { setForm(null); refresh(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={c ? c.name : 'איש צוות'} footer={<><Button onClick={onClose}>סגירה</Button><Button variant="primary" disabled={!c} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      {!c || !f ? <Spinner /> : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">{c.active ? <Badge tone="green">פעיל</Badge> : <Badge>לא פעיל (עזב)</Badge>}{c.roles.map((r) => <Badge key={r.key} tone="blue">{r.label}</Badge>)}
            {c.email && <span className="text-slate-500">{c.email}</span>}</div>
          <p className="text-xs text-slate-500">סטטוס, מייל ותפקידים נערכים במסך ההגדרות.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="טלפון"><Input value={f.phone} onChange={(e) => setForm({ ...f, phone: e.target.value })} /></Field>
            <Field label="איש הצוות הוא גם חבר?" hint={c.member ? undefined : 'חיפוש חבר לקישור לכרטיס שלו'}>
              {f.member
                ? <div className="flex items-center gap-2"><Link className="text-teal-700 hover:underline" to={`/members/${f.member.id}`}>{c.member?.name ?? 'כרטיס החבר'}</Link><Button onClick={() => setForm({ ...f, member: null })}>ניתוק</Button></div>
                : <MemberPicker value={null} onChange={(m) => setForm({ ...f, member: m })} selectable />}
            </Field>
          </div>
          <Field label="הערות"><Textarea value={f.notes} onChange={(e) => setForm({ ...f, notes: e.target.value })} /></Field>
          <section><h4 className="mb-1 font-semibold">תעודות והכשרות</h4>
            {c.files.length ? <ul className="space-y-1">{c.files.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2"><a className="inline-flex items-center gap-1 text-teal-700 hover:underline" href={`/api/staff/${id}/files/${x.id}/download`}><Download className="size-3.5" aria-hidden /> {x.name}</a><span className="text-slate-500">{fmtDateTime(x.createdAt)}</span></li>)}</ul> : <p className="text-slate-500">לא הועלו קבצים.</p>}
            <div className="mt-2"><UploadButton path={`/staff/${id}/files`} label="העלאת תעודה או הכשרה" onDone={refresh} /></div></section>
          <section><h4 className="mb-1 font-semibold">הוצאות שהזמין</h4><OrdersTable rows={c.ordersPlaced} caption="הוצאות שהזמין" /></section>
          <section><h4 className="mb-1 font-semibold">החזרי הוצאות</h4><OrdersTable rows={c.refunds} caption="החזרי הוצאות" /></section>
          <InlineAlert tone="blue">שורות שכר ובונוסים עוד לא נבנו: הן תלויות בהגדרת מודול השכר באפיון.</InlineAlert>
        </div>
      )}
    </Dialog>
  );
}

export default function StaffPage() {
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffRow[]>('/staff') });
  const [open, setOpen] = useState<number | null>(null);
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const cols: Column<StaffRow>[] = [
    { key: 'n', header: 'שם', cell: (u) => <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setOpen(u.id)}>{u.name}</button> },
    { key: 'r', header: 'תפקידים', cell: (u) => u.roles.map((r) => r.label).join(', ') },
    { key: 'p', header: 'טלפון', cell: (u) => u.phone ?? '' },
    { key: 's', header: 'סטטוס', cell: (u) => u.active ? <Badge tone="green">פעיל</Badge> : <Badge>לא פעיל</Badge> },
  ];
  return (
    <div>
      <PageHeader title="אנשי צוות" subtitle="כרטיס לכל איש צוות: פרטים, תעודות, הערות, הוצאות והחזרים." />
      <Card className="p-4"><DataTable caption="אנשי צוות" columns={cols} rows={q.data} rowKey={(u) => u.id} empty={<EmptyState title="אין אנשי צוות" text="" />} /></Card>
      {open !== null && <CardDialog id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
