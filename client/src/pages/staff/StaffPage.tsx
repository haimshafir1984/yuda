import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { LEVEL, useCan } from '../../lib/auth';
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format';
import { RoleFields } from '../account/UsersAdmin';

interface StaffRow { id: number; name: string; active: boolean; phone: string | null; email: string | null; roles: { key: string; label: string }[]; memberId: number | null; jobTitle: string | null; systemAccess: boolean }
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
  const [form, setForm] = useState<{ phone: string; notes: string; jobTitle: string; member: PickedMember | null } | null>(null);
  const c = q.data;
  const f = form ?? (c ? { phone: c.phone ?? '', notes: c.notes ?? '', jobTitle: c.jobTitle ?? '', member: c.member ? ({ id: c.member.id, name: c.member.name } as unknown as PickedMember) : null } : null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['staff'] }); };
  const save = useAction(() => api.put(`/staff/${id}`, { ...(c!.member ? {} : { phone: f!.phone, memberId: f!.member?.id ?? null }), notes: f!.notes, jobTitle: f!.jobTitle }), { success: 'נשמר', onSuccess: () => { setForm(null); refresh(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={c ? c.name : 'איש צוות'} footer={<><Button onClick={onClose}>סגירה</Button><Button variant="primary" disabled={!c} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      {!c || !f ? <Spinner /> : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">{c.active ? <Badge tone="green">פעיל</Badge> : <Badge>לא פעיל (עזב)</Badge>}{c.roles.map((r) => <Badge key={r.key} tone="blue">{r.label}</Badge>)}{!c.systemAccess && <Badge tone="amber">ללא גישה למערכת</Badge>}
            {c.email && <span className="text-slate-500">{c.email}</span>}</div>
          {c.systemAccess && <p className="text-xs text-slate-500">סטטוס, מייל והרשאות נערכים במסך ההגדרות.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="תפקיד" hint="למשל מבשלת. נפרד מההרשאות במערכת"><Input value={f.jobTitle} onChange={(e) => setForm({ ...f, jobTitle: e.target.value })} /></Field>
            <Field label="טלפון" hint={c.member ? 'מכרטיס החבר' : undefined}><Input disabled={!!c.member} value={f.phone} onChange={(e) => setForm({ ...f, phone: e.target.value })} /></Field>
            {c.member
              ? <p>חבר בחצר: <Link className="text-teal-700 hover:underline" to={`/members/${c.member.id}`}>{c.member.name}</Link> <span className="text-xs text-slate-500">(לא ניתן לשינוי)</span></p>
              : <div><MemberPicker label="חבר בחצר (אם כן, לקשר לכרטיס שלו)" value={f.member} onChange={(m) => setForm({ ...f, member: m })} />{f.member && <p className="mt-1 text-xs text-amber-700">אחרי השמירה אי אפשר לשנות את הקישור.</p>}</div>}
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

type RoleInfo = { roles: { role: string; label: string; permissions: Record<string, number> }[] };

/** איש צוות חדש: קודם שואלים אם הוא חבר בחצר, ואז אם יש לו גישה למערכת */
function NewStaffDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['auth', 'roles'], queryFn: () => api.get<RoleInfo>('/auth/roles') });
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [member, setMember] = useState<PickedMember | null>(null);
  const [access, setAccess] = useState<boolean | null>(null);
  const [f, setF] = useState({ name: '', phone: '', email: '', jobTitle: '' });
  const [choice, setChoice] = useState<{ role: string; extraRoles: string[] }>({ role: '', extraRoles: [] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [link, setLink] = useState('');
  const create = useAction(() => api.post<{ activationLink: string | null }>('/staff', {
    ...(isMember ? { memberId: member!.id } : { name: f.name, phone: f.phone, email: f.email }),
    jobTitle: f.jobTitle, systemAccess: access, ...(access ? choice : {}),
  }), {
    success: 'איש הצוות נוסף',
    silentCodes: ['VALIDATION', 'USER_EXISTS', 'MEMBER_NOT_ELIGIBLE', 'DUPLICATE'],
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['staff'] }); qc.invalidateQueries({ queryKey: ['accounts'] }); if (r.activationLink) setLink(r.activationLink); else onClose(); },
    onError: (e: ApiError) => setErrors(e.fields && Object.keys(e.fields).length ? e.fields : { _: e.message }),
  });
  const yesNo = (legend: string, value: boolean | null, set: (v: boolean) => void, name: string) => (
    <fieldset>
      <legend className="mb-1 font-medium text-slate-700">{legend}</legend>
      <div className="flex gap-4">{[true, false].map((v) => <label key={String(v)} className="flex items-center gap-1.5"><input type="radio" name={name} checked={value === v} onChange={() => { set(v); setErrors({}); }} />{v ? 'כן' : 'לא'}</label>)}</div>
    </fieldset>
  );
  const ready = isMember !== null && access !== null && (isMember ? !!member : !!f.name.trim()) && (!access || !!choice.role);
  const problems = Object.values(errors);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="איש צוות חדש"
      footer={link ? <Button onClick={onClose}>סגירה</Button> : <><Button variant="primary" disabled={!ready} loading={create.isPending} onClick={() => { setErrors({}); create.mutate(undefined); }}>הוספה</Button><Button onClick={onClose}>ביטול</Button></>}>
      {link ? (
        <div className="space-y-2 text-sm">
          <p>קישור ההפעלה (48 שעות, שימוש אחד). לשלוח לאיש הצוות בערוץ בטוח:</p>
          <p dir="ltr" className="select-all break-all rounded-md bg-slate-100 p-2 font-mono text-xs">{link}</p>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          {yesNo('האם הוא חבר בחצר?', isMember, setIsMember, 'isMember')}
          {isMember && <><MemberPicker value={member} onChange={(m) => { setMember(m); setErrors({}); }} /><p className="text-xs text-slate-500">הטלפון והמייל מגיעים מכרטיס החבר. את הקישור לחבר אי אפשר לשנות אחר כך.</p></>}
          {isMember === false && (
            <>
              <Field label="שם מלא" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="טלפון"><Input type="tel" ltr value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="מייל"><Input type="email" ltr value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            </>
          )}
          {isMember !== null && (
            <>
              <Field label="תפקיד" hint="למשל מבשלת. נפרד מההרשאות במערכת"><Input value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} /></Field>
              {yesNo('גישה למערכת?', access, setAccess, 'access')}
              {access && roles.data && <RoleFields roles={roles.data.roles.filter((r) => r.role !== 'DEMO_ADMIN')} value={choice} onChange={setChoice} />}
            </>
          )}
          {!!problems.length && <InlineAlert tone="red">{[...new Set(problems)].join('. ')}</InlineAlert>}
        </div>
      )}
    </Dialog>
  );
}

export default function StaffPage() {
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffRow[]>('/staff') });
  const [open, setOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const canCreate = useCan('settings', LEVEL.MANAGE);
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const cols: Column<StaffRow>[] = [
    { key: 'n', header: 'שם', cell: (u) => <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setOpen(u.id)}>{u.name}</button> },
    { key: 'j', header: 'תפקיד', cell: (u) => u.jobTitle ?? '' },
    { key: 'r', header: 'הרשאות', cell: (u) => (u.systemAccess ? u.roles.map((r) => r.label).join(', ') : <span className="text-slate-500">ללא גישה למערכת</span>) },
    { key: 'p', header: 'טלפון', cell: (u) => u.phone ?? '' },
    { key: 's', header: 'סטטוס', cell: (u) => u.active ? <Badge tone="green">פעיל</Badge> : <Badge>לא פעיל</Badge> },
  ];
  return (
    <div>
      <PageHeader title="אנשי צוות" subtitle="כרטיס לכל איש צוות: פרטים, תעודות, הערות, הוצאות והחזרים." />
      <Card className="p-4">{canCreate && <div className="mb-3 flex justify-end"><Button variant="primary" onClick={() => setCreating(true)}>איש צוות חדש</Button></div>}<DataTable caption="אנשי צוות" columns={cols} rows={q.data} rowKey={(u) => u.id} empty={<EmptyState title="אין אנשי צוות" text="" />} /></Card>
      {creating && <NewStaffDialog onClose={() => setCreating(false)} />}
      {open !== null && <CardDialog id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
