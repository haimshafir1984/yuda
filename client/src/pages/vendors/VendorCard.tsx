import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Mail, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { fmtDateTime, fmtMoney, treatmentStatusLabel, treatmentStatusTone } from '../../lib/format';
import type { TreatmentStatus } from '../../lib/types';
import { ExpenseLine, ExpenseTable } from '../finance/financeShared';
import { Patient, VendorBadges, VendorDetail, VendorEditor, VendorFileLink, VendorMeta, VendorTherapist, isTherapyKind } from './vendorShared';

const FILE_LABEL: Record<string, string> = { VENDOR_CONTRACT: 'חוזה חתום', THERAPIST_CV: 'קורות חיים', THERAPIST_CERTIFICATE: 'תעודה' };

export default function VendorCard() {
  const { id } = useParams();
  const nav = useNavigate();
  const { readOnly } = useEditState();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['vendor', id], queryFn: () => api.get<{ meta: VendorMeta; vendor: VendorDetail }>(`/vendors/${id}`) });
  const [editing, setEditing] = useState(false);
  const [therapist, setTherapist] = useState<VendorTherapist | 'new' | null>(null);
  const guidelines = useAction(() => api.post(`/vendors/${id}/guidelines`), { success: 'מייל ההנחיות נוסף לתיבת היוצאות. בהדגמה אין שליחה אמיתית' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const { meta, vendor: v } = q.data;
  const therapy = isTherapyKind(v.kind);
  const refresh = () => void qc.invalidateQueries();

  return (
    <>
      <PageHeader
        title={v.name}
        breadcrumbs={[{ label: 'ספקים', to: '/vendors' }, { label: v.name }]}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone="teal">{meta.kinds[v.kind]}</Badge><span>תחום: {v.domainName ?? '—'}</span><VendorBadges v={v} /></span>}
        actions={<>
          {!readOnly && <Button onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> עריכה</Button>}
          <Button onClick={() => nav('/vendors')}><ArrowRight className="size-4" aria-hidden /> חזרה לרשימה</Button>
        </>}
      />
      <div className="space-y-3">
        {v.missingContract && <InlineAlert>לכרטיס אין חוזה חתום. בלעדיו אי אפשר לשלוח מייל הנחיות.</InlineAlert>}
        <Card className="space-y-3 p-4 text-sm">
          <h2 className="text-base font-semibold">פרטים</h2>
          {v.description && <p className="whitespace-pre-line">{v.description}</p>}
          <p className="text-slate-500">נפתח ב-{fmtDateTime(v.createdAt)}{v.createdByName ? ` על ידי ${v.createdByName}` : ''}</p>
          <div>
            <h3 className="font-medium">אנשי קשר</h3>
            {!v.contacts.length && <p className="text-slate-500">לא הוזנו אנשי קשר.</p>}
            <ul className="space-y-0.5">
              {v.contacts.map((c) => (
                <li key={c.id}><b>{c.name}</b>{c.role ? ` · ${c.role}` : ''}{c.phone ? <> · <Ltr>{c.phone}</Ltr></> : null}{c.email ? <> · <Ltr>{c.email}</Ltr></> : null}</li>
              ))}
            </ul>
          </div>
        </Card>

        <Card className="space-y-3 p-4 text-sm">
          <h2 className="text-base font-semibold">חוזה ומייל הנחיות</h2>
          <Files vendorId={v.id} files={v.files} empty="עדיין לא הועלה חוזה." />
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && <UploadButton path={`/vendors/${v.id}/files?category=VENDOR_CONTRACT`} label="העלאת חוזה חתום" onDone={refresh} />}
            {!readOnly && (
              <Button disabled={therapy && v.missingContract} loading={guidelines.isPending} onClick={() => guidelines.mutate(undefined)}>
                <Mail className="size-4" aria-hidden /> {therapy ? 'שלח מייל הנחיות למטפל' : 'שלח מייל הנחיות לספק'}
              </Button>
            )}
          </div>
          <p className="text-slate-500">{v.guidelinesSentAt ? `נשלח לאחרונה: ${fmtDateTime(v.guidelinesSentAt)}` : 'הנחיות עוד לא נשלחו. השליחה היא רשות.'}</p>
        </Card>

        {v.kind === 'THERAPIST' && v.therapists[0] && <TherapistBlock vendorId={v.id} t={v.therapists[0]} readOnly={readOnly} single />}

        {v.kind === 'MULTI_THERAPIST' && (
          <>
            <div className="flex items-center justify-between pt-2">
              <h2 className="text-base font-semibold">מטפלים ({v.therapists.length})</h2>
              {!readOnly && <Button size="sm" variant="primary" onClick={() => setTherapist('new')}><Plus className="size-4" aria-hidden /> מטפל חדש</Button>}
            </div>
            {!v.therapists.length && <Card><EmptyState title="עדיין אין מטפלים" /></Card>}
            {v.therapists.map((t) => <TherapistBlock key={t.id} vendorId={v.id} t={t} readOnly={readOnly} onEdit={() => setTherapist(t)} />)}
          </>
        )}

        <Ledger vendorId={v.id} />
      </div>
      {editing && <VendorEditor meta={meta} current={v} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {therapist && <TherapistEditor vendorId={v.id} current={therapist === 'new' ? null : therapist} onClose={() => setTherapist(null)} />}
    </>
  );
}

/** שורות ההוצאה של הספק. מוצגות למי שיש לו גישה לכספים */
function Ledger({ vendorId }: { vendorId: number }) {
  const finance = useAuth().can('finance', 1);
  const q = useQuery({ queryKey: ['vendor-ledger', vendorId], queryFn: () => api.get<{ items: ExpenseLine[]; total: number; unpaid: number }>(`/finance/vendors/${vendorId}/expenses`), enabled: finance });
  if (!finance) return <Card className="p-4 text-sm"><h2 className="text-base font-semibold">כרטסת</h2><p className="text-slate-500">הכרטסת מוצגת למי שיש לו גישה לכספים.</p></Card>;
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Card>
      <h2 className="border-b border-slate-200 p-3 text-base font-semibold">כרטסת · סה״כ {fmtMoney(q.data.total)}, מתוך זה טרם שולם {fmtMoney(q.data.unpaid)}</h2>
      <ExpenseTable caption="כרטסת הספק" lines={q.data.items} hide={['payee']} empty="עדיין אין שורות הוצאה לספק" />
    </Card>
  );
}

function Files({ vendorId, files, empty }: { vendorId: number; files: FileInfo[]; empty: string }) {
  if (!files.length) return <p className="text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-1">
      {files.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center gap-2">
          <Badge>{FILE_LABEL[f.category] ?? f.category}</Badge>
          <VendorFileLink vendorId={vendorId} file={f} />
          <span className="text-slate-500">{fmtDateTime(f.createdAt)}{f.uploadedBy ? ` · ${f.uploadedBy}` : ''}</span>
        </li>
      ))}
    </ul>
  );
}

function TherapistBlock({ vendorId, t, readOnly, single, onEdit }: { vendorId: number; t: VendorTherapist; readOnly: boolean; single?: boolean; onEdit?: () => void }) {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries();
  const upload = (category: string, label: string) => <UploadButton path={`/vendors/${vendorId}/files?category=${category}&therapist=${t.id}`} label={label} onDone={refresh} />;
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          {single ? 'פרטי המטפל' : t.fullName}
          <Badge tone={t.active ? 'green' : 'gray'}>{t.active ? 'פעיל' : 'לא פעיל'}</Badge>
        </h2>
        {onEdit && !readOnly && <Button size="sm" onClick={onEdit}><Pencil className="size-3.5" aria-hidden /> עריכה</Button>}
      </div>
      <p className="flex flex-wrap gap-x-4">
        <span>טלפון: {t.phone ? <Ltr>{t.phone}</Ltr> : '—'}</span>
        <span>מייל: {t.email ? <Ltr>{t.email}</Ltr> : '—'}</span>
        <span>מחיר לפגישה: {fmtMoney(t.pricePerSession)}</span>
      </p>
      <div className="space-y-2">
        <h3 className="font-medium">קורות חיים ותעודות</h3>
        <Files vendorId={vendorId} files={t.files} empty="לא הועלו קבצים." />
        {!readOnly && <div className="flex flex-wrap gap-2">{upload('THERAPIST_CV', 'העלאת קורות חיים')}{upload('THERAPIST_CERTIFICATE', 'העלאת תעודה')}</div>}
      </div>
      <div>
        <h3 className="font-medium">מטופלים</h3>
        <Patients patients={t.patients} />
      </div>
    </Card>
  );
}

function Patients({ patients }: { patients: Patient[] | null }) {
  if (patients === null) return <p className="text-slate-500">רשימת המטופלים מוצגת רק למי שמורשה לראות שפ״ח.</p>;
  if (!patients.length) return <p className="text-slate-500">אין מטופלים.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {patients.map((p) => (
        <li key={p.treatmentId} className="flex flex-wrap items-center gap-3 py-1.5">
          <Link className="font-medium text-teal-700 hover:underline" to={`/members/${p.memberId}`}>{p.memberName}</Link>
          <Badge tone={treatmentStatusTone(p.status as TreatmentStatus)}>{treatmentStatusLabel[p.status as TreatmentStatus] ?? p.status}</Badge>
          <Link className="text-teal-700 underline" to={`/treatments/${p.treatmentId}`}>כרטיס שפ״ח</Link>
          {!p.current && <span className="text-slate-500">טופל בעבר</span>}
        </li>
      ))}
    </ul>
  );
}

function TherapistEditor({ vendorId, current, onClose }: { vendorId: number; current: VendorTherapist | null; onClose: () => void }) {
  const [f, setF] = useState({ fullName: current?.fullName ?? '', phone: current?.phone ?? '', email: current?.email ?? '', price: current ? String(current.pricePerSession) : '', active: current?.active ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(
    () => {
      const body = { fullName: f.fullName, phone: f.phone, email: f.email, pricePerSession: Number(f.price), active: f.active };
      return current ? api.put(`/vendors/${vendorId}/therapists/${current.id}`, body) : api.post(`/vendors/${vendorId}/therapists`, body);
    },
    { success: 'המטפל נשמר', silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setErrors(e.fields) },
  );
  const submit = () => {
    const e: Record<string, string> = {};
    if (!f.fullName.trim()) e.fullName = 'יש להזין שם';
    if (f.price === '') e.pricePerSession = 'יש להזין מחיר לפגישה';
    setErrors(e);
    if (!Object.keys(e).length) save.mutate(undefined);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()} title={current ? 'עריכת מטפל' : 'מטפל חדש'}
      footer={<><Button variant="primary" loading={save.isPending} onClick={submit}>שמירה</Button><Button onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="שם" required error={errors.fullName} className="sm:col-span-2"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label="טלפון"><Input ltr type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="מייל" error={errors.email}><Input ltr type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="מחיר לפגישה (ש״ח)" required error={errors.pricePerSession}><Input ltr type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <div className="flex items-center pt-5"><Checkbox label="פעיל" checked={f.active} onChange={(v) => setF({ ...f, active: v })} /></div>
      </div>
    </Dialog>
  );
}
