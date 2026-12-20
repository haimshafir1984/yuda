import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Card, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';

interface Contact { name: string; role: string | null; phone: string | null; email: string | null }
interface Partnership {
  id: number; name: string; createdByName: string; createdDate: string; method: string;
  meetingOurs: string | null; meetingTheirs: string | null; meetingPlace: string | null; meetingSummary: string | null;
  essence: string | null; howToRefer: string | null; suitableFor: string | null; contacts: Contact[];
}
interface Data { methods: Record<string, string>; items: Partnership[] }

const TEXT_FIELDS = [
  ['essence', 'מהות השת״פ'], ['howToRefer', 'אופן ההפניה לשירות'], ['suitableFor', 'למי זה מתאים'],
] as const;
const MEETING_FIELDS = [
  ['meetingOurs', 'מי היה בפגישה מהחצר'], ['meetingTheirs', 'מי היה בפגישה מהצד השני'], ['meetingPlace', 'איפה התקיימה הפגישה'], ['meetingSummary', 'סיכום הפגישה'],
] as const;

export default function PartnershipsPage() {
  const { readOnly } = useEditState();
  const data = useQuery({ queryKey: ['partnerships'], queryFn: () => api.get<Data>('/partnerships') });
  const [editing, setEditing] = useState<Partnership | 'new' | null>(null);
  const [search, setSearch] = useState('');
  if (data.isLoading) return <Spinner />;
  if (data.error || !data.data) return <ErrorBlock error={data.error} onRetry={() => data.refetch()} />;
  const q = search.trim();
  const items = data.data.items.filter((p) => !q || [p.name, p.essence, p.suitableFor, ...p.contacts.map((c) => c.name)].some((t) => t?.includes(q)));

  return (
    <>
      <PageHeader title="שיתופי פעולה" subtitle="תיעוד פנימי של המחלקה הסוציאלית. לא מקושר לחברים, לכספים או לאירועים." breadcrumbs={[{ label: 'שיתופי פעולה' }]} actions={!readOnly && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> שת״פ חדש</Button>} />
      <Input type="search" aria-label="חיפוש שיתוף פעולה" placeholder="חיפוש לפי מענה, איש קשר או התאמה" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-3 max-w-md" />
      {!items.length && <Card><EmptyState title="לא נמצאו שיתופי פעולה" /></Card>}
      <div className="space-y-3">
        {items.map((p) => (
          <Card key={p.id} className="p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{p.name}</h2>
                <p className="text-slate-500">נוצר {fmtDate(p.createdDate)} &nbsp; על ידי {p.createdByName}</p>
              </div>
              {!readOnly && <Button size="sm" onClick={() => setEditing(p)}>עריכה</Button>}
            </div>
            {p.contacts.length > 0 && <p className="mt-2 font-medium text-slate-700">איש קשר:</p>}
            {p.contacts.length > 0 && <ul className="space-y-0.5">{p.contacts.map((c, i) => <li key={i}><b>{c.name}</b>{c.role ? ` · ${c.role}` : ''}</li>)}</ul>}
            {p.essence && <dl className="mt-2"><dt className="text-slate-500">מהות השת״פ</dt><dd className="whitespace-pre-line">{p.essence}</dd></dl>}
            <details className="mt-2"><summary className="cursor-pointer text-teal-700">פרטים נוספים</summary>
              <dl className="mt-1 space-y-1">
                <div><dt className="text-slate-500">אופן יצירת השת״פ</dt><dd>{data.data!.methods[p.method]}</dd></div>
                {p.contacts.some((c) => c.phone || c.email) && (
                  <div><dt className="text-slate-500">פרטי קשר</dt><dd>{p.contacts.map((c, i) => <div key={i}><b>{c.name}</b>{c.phone ? <> · <Ltr>{c.phone}</Ltr></> : null}{c.email ? <> · <Ltr>{c.email}</Ltr></> : null}</div>)}</dd></div>
                )}
                {p.howToRefer && <div><dt className="text-slate-500">אופן ההפניה לשירות</dt><dd className="whitespace-pre-line">{p.howToRefer}</dd></div>}
                {p.suitableFor && <div><dt className="text-slate-500">למי זה מתאים</dt><dd className="whitespace-pre-line">{p.suitableFor}</dd></div>}
                {p.method === 'MEETING' && MEETING_FIELDS.map(([k, label]) => p[k] && <div key={k}><dt className="text-slate-500">{label}</dt><dd className="whitespace-pre-line">{p[k]}</dd></div>)}
              </dl>
            </details>
          </Card>
        ))}
      </div>
      {editing && <Editor current={editing === 'new' ? null : editing} methods={data.data.methods} onClose={() => setEditing(null)} />}
    </>
  );
}

function Editor({ current, methods, onClose }: { current: Partnership | null; methods: Record<string, string>; onClose: () => void }) {
  const { me } = useAuth();
  const [f, setF] = useState(() => ({
    name: current?.name ?? '', createdByName: current?.createdByName ?? me?.user?.name ?? '', createdDate: current?.createdDate ?? todayStr(), method: current?.method ?? '',
    meetingOurs: current?.meetingOurs ?? '', meetingTheirs: current?.meetingTheirs ?? '', meetingPlace: current?.meetingPlace ?? '', meetingSummary: current?.meetingSummary ?? '',
    essence: current?.essence ?? '', howToRefer: current?.howToRefer ?? '', suitableFor: current?.suitableFor ?? '',
  }));
  const [contacts, setContacts] = useState<Contact[]>(current?.contacts.map(({ name, role, phone, email }) => ({ name, role, phone, email })) ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = useAction(() => (current ? api.put(`/partnerships/${current.id}`, { ...f, contacts }) : api.post('/partnerships', { ...f, contacts })), {
    success: 'נשמר', silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setErrors(e.fields),
  });
  const contact = (i: number, k: keyof Contact, v: string) => setContacts(contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={current ? 'עריכת שת״פ' : 'שת״פ חדש'} footer={<><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="שם המענה" required error={errors.name} className="md:col-span-2"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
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
          {Object.keys(errors).some((k) => k.startsWith('contacts')) && <InlineAlert tone="red">לכל איש קשר צריך שם.</InlineAlert>}
        </div>
        <Field label="יוצר השת״פ" required error={errors.createdByName}><Input value={f.createdByName} onChange={(e) => set('createdByName', e.target.value)} /></Field>
        <Field label="תאריך יצירה" error={errors.createdDate}><Input type="date" value={f.createdDate} onChange={(e) => set('createdDate', e.target.value)} /></Field>
        <Field label="אופן יצירת השת״פ" required error={errors.method}>
          <Select value={f.method} onChange={(e) => set('method', e.target.value)}>
            <option value="">בחרו</option>
            {Object.entries(methods).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        {f.method === 'MEETING' && MEETING_FIELDS.map(([k, label]) => (k === 'meetingSummary'
          ? <Field key={k} label={label} className="md:col-span-2"><Textarea className="!min-h-16" value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>
          : <Field key={k} label={label}><Input value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>))}
        {TEXT_FIELDS.map(([k, label]) => <Field key={k} label={label} className="md:col-span-2"><Textarea value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>)}
      </div>
    </Dialog>
  );
}
