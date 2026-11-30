import { Download, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Badge, Button, Checkbox, Dialog, Field, InlineAlert, Input, Select, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

export type VendorKind = 'REGULAR' | 'THERAPIST' | 'MULTI_THERAPIST';
export interface VendorMeta {
  kinds: Record<VendorKind, string>; therapyDomain: string; domains: { id: number; name: string; active: boolean }[];
  creatableKinds: VendorKind[]; fullAccess: boolean;
}
export interface VendorSummary {
  id: number; name: string; kind: VendorKind; domainId: number | null; domainName: string | null; description: string | null;
  redFlag?: boolean; blackFlag?: boolean; missingContract: boolean; therapistCount: number;
}
export interface VendorContact { id?: number; name: string; role: string | null; phone: string | null; email: string | null }
export interface Patient { treatmentId: number; memberId: number; memberName: string; status: string; current: boolean }
export interface VendorTherapist {
  id: number; fullName: string; phone: string | null; email: string | null; pricePerSession: number; active: boolean;
  files: FileInfo[]; patients: Patient[] | null;
}
export interface VendorDetail extends VendorSummary {
  guidelinesSentAt: string | null; createdByName: string | null; createdAt: string;
  contacts: VendorContact[]; files: FileInfo[]; therapists: VendorTherapist[];
}

export const isTherapyKind = (k: VendorKind) => k !== 'REGULAR';

export function VendorBadges({ v }: { v: VendorSummary }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {v.redFlag && <Badge tone="red">דגל אדום</Badge>}
      {v.blackFlag && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-medium text-white">דגל שחור</span>}
      {v.missingContract && <Badge tone="amber">חסר חוזה חתום</Badge>}
    </span>
  );
}

export const VendorFileLink = ({ vendorId, file }: { vendorId: number; file: FileInfo }) => (
  <a href={`/api/vendors/${vendorId}/files/${file.id}/download`} className="inline-flex items-center gap-1 text-teal-700 hover:underline"><Download className="size-3.5" aria-hidden /> {file.name}</a>
);

/** פתיחה ועריכה של כרטיס ספק */
export function VendorEditor({ meta, current, initialKind, onClose, onSaved }: {
  meta: VendorMeta; current: VendorDetail | null; initialKind?: VendorKind; onClose: () => void; onSaved: (v: VendorDetail) => void;
}) {
  const own = current?.kind === 'THERAPIST' ? current.therapists[0] : undefined;
  const [f, setF] = useState(() => ({
    kind: (current?.kind ?? (initialKind && meta.creatableKinds.includes(initialKind) ? initialKind : meta.creatableKinds[0])) as VendorKind,
    name: current?.name ?? '', domainId: current?.domainId ? String(current.domainId) : '', description: current?.description ?? '',
    redFlag: current?.redFlag ?? false, blackFlag: current?.blackFlag ?? false,
    phone: own?.phone ?? '', email: own?.email ?? '', price: own ? String(own.pricePerSession) : '', active: own?.active ?? true,
  }));
  const [contacts, setContacts] = useState<VendorContact[]>(current?.contacts.map(({ name, role, phone, email }) => ({ name, role, phone, email })) ?? []);
  const [contract, setContract] = useState<FileInfo | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const therapy = isTherapyKind(f.kind);
  const single = f.kind === 'THERAPIST';
  // כרטיס שנוצר אוטומטית בלי מטפל (לא אמור לקרות) לא שולח פרטי מטפל
  const sendsTherapist = single && (!current || !!own);

  const save = useAction<void, VendorDetail>(
    () => {
      const body = {
        name: f.name, kind: f.kind, domainId: !therapy && f.domainId ? Number(f.domainId) : null, description: f.description, contacts,
        ...(meta.fullAccess ? { redFlag: f.redFlag, blackFlag: f.blackFlag } : {}),
        therapist: sendsTherapist ? { phone: f.phone, email: f.email, pricePerSession: f.price === '' ? undefined : Number(f.price), active: f.active } : null,
        contractFileId: contract?.id ?? null,
      };
      return current ? api.put<VendorDetail>(`/vendors/${current.id}`, body) : api.post<VendorDetail>('/vendors', body);
    },
    { success: 'כרטיס הספק נשמר', silentCodes: ['VALIDATION'], onSuccess: onSaved, onError: (e: ApiError) => setErrors(e.fields) },
  );

  const submit = () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = 'יש להזין שם';
    if (sendsTherapist && f.price === '') e['therapist.pricePerSession'] = 'יש להזין מחיר לפגישה';
    if (!current && therapy && !contract) e.contractFileId = 'בפתיחת כרטיס של מטפל חובה לצרף חוזה חתום';
    setErrors(e);
    if (!Object.keys(e).length) save.mutate();
  };
  const contact = (i: number, k: 'name' | 'role' | 'phone' | 'email', v: string) => setContacts(contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const domains = meta.domains.filter((d) => d.active || d.id === current?.domainId);

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()} wide title={current ? 'עריכת כרטיס ספק' : 'ספק חדש'}
      footer={<><Button variant="primary" loading={save.isPending} onClick={submit}>שמירה</Button><Button onClick={onClose} disabled={save.isPending}>ביטול</Button></>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="סוג ספק" error={errors.kind}>
          <Select value={f.kind} disabled={!!current || meta.creatableKinds.length === 1} onChange={(e) => set('kind', e.target.value as VendorKind)}>
            {(current ? [current.kind] : meta.creatableKinds).map((k) => <option key={k} value={k}>{meta.kinds[k]}</option>)}
          </Select>
        </Field>
        <Field label={single ? 'שם המטפל' : 'שם הספק'} required error={errors.name}><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="תחום" error={errors.domainId} hint={therapy ? 'בספק מסוג מטפל התחום תמיד "טיפול"' : undefined}>
          {therapy ? <Input value={meta.therapyDomain} disabled /> : (
            <Select value={f.domainId} onChange={(e) => set('domainId', e.target.value)}>
              <option value="">בלי תחום</option>
              {domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="תיאור (רשות)" className="md:col-span-2"><Textarea className="!min-h-16" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        {sendsTherapist && (
          <>
            <Field label="טלפון המטפל"><Input ltr type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="מייל המטפל" error={errors['therapist.email']}><Input ltr type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="מחיר לפגישה (ש״ח)" required error={errors['therapist.pricePerSession']} hint="שינוי מחיר לא משנה דיווחים קיימים">
              <Input ltr type="number" min={0} step="0.01" value={f.price} onChange={(e) => set('price', e.target.value)} />
            </Field>
            <div className="flex items-center pt-5"><Checkbox label="מטפל פעיל (אפשר לשייך לטיפול)" checked={f.active} onChange={(v) => set('active', v)} /></div>
          </>
        )}
        {!current && therapy && (
          <div className="space-y-1 md:col-span-2">
            <p className="text-sm font-medium text-slate-700">חוזה חתום (חובה)</p>
            <UploadButton<FileInfo> path="/vendor-uploads" label={contract ? 'החלפת קובץ' : 'צירוף חוזה חתום'} onDone={(file) => { setContract(file); setErrors((p) => ({ ...p, contractFileId: '' })); }} />
            {contract && <p className="text-sm text-slate-600">צורף: {contract.name}</p>}
            {errors.contractFileId && <p role="alert" className="text-sm text-red-700">{errors.contractFileId}</p>}
          </div>
        )}
        {meta.fullAccess && (
          <fieldset className="flex flex-wrap gap-4 md:col-span-2">
            <legend className="mb-1 text-sm font-medium text-slate-700">דגלים (סימון פנימי)</legend>
            <Checkbox label="דגל אדום" checked={f.redFlag} onChange={(v) => set('redFlag', v)} />
            <Checkbox label="דגל שחור" checked={f.blackFlag} onChange={(v) => set('blackFlag', v)} />
          </fieldset>
        )}
        <div className="space-y-2 md:col-span-2">
          <p className="text-sm font-medium text-slate-700">אנשי קשר</p>
          {contacts.map((c, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1fr_1fr_auto]">
              <Input aria-label="שם איש קשר" placeholder="שם" value={c.name} onChange={(e) => contact(i, 'name', e.target.value)} />
              <Input aria-label="תפקיד" placeholder="תפקיד" value={c.role ?? ''} onChange={(e) => contact(i, 'role', e.target.value)} />
              <Input aria-label="טלפון" placeholder="טלפון" value={c.phone ?? ''} onChange={(e) => contact(i, 'phone', e.target.value)} />
              <Input aria-label="מייל" placeholder="מייל" value={c.email ?? ''} onChange={(e) => contact(i, 'email', e.target.value)} />
              <Button variant="ghost" aria-label="הסרת איש קשר" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
            </div>
          ))}
          <Button size="sm" onClick={() => setContacts([...contacts, { name: '', role: '', phone: '', email: '' }])}><Plus className="size-4" aria-hidden /> איש קשר</Button>
          {Object.keys(errors).some((k) => k.startsWith('contacts')) && <InlineAlert tone="red">בדקו את אנשי הקשר: לכל אחד צריך שם, ומייל תקין אם הוזן.</InlineAlert>}
        </div>
      </div>
    </Dialog>
  );
}
