import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileInfo, UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Button, Card, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, todayStr } from '../../lib/format';
import { useFieldErrors } from './ExpenseDialogs';
import { Order } from './financeShared';
import { OrderCard } from './OrderCards';

interface Meta {
  kinds: Record<string, string>;
  activities: { id: number; name: string; sessions: { id: number; date: string }[] }[];
  subcategories: { id: number; category: string; groupName: string | null; name: string }[];
  vendors: { id: number; name: string }[];
  members: { id: number; name: string }[];
}

export default function OrdersPage() {
  const [params] = useSearchParams();
  const meta = useQuery({ queryKey: ['order-meta'], queryFn: () => api.get<Meta>('/expense-orders/meta') });
  const mine = useQuery({ queryKey: ['my-orders'], queryFn: () => api.get<Order[]>('/expense-orders') });
  const [formKey, setFormKey] = useState(0);
  const [sent, setSent] = useState<string | null>(null);
  if (meta.isLoading || mine.isLoading) return <Spinner />;
  if (meta.error || !meta.data) return <ErrorBlock error={meta.error} onRetry={() => meta.refetch()} />;
  return (
    <>
      <PageHeader title="הזמנת הוצאות" breadcrumbs={[{ label: 'הזמנת הוצאות' }]} subtitle="מזמינים, מבקשים או מדווחים. כל הזמנה מחכה לאישור של מנהלת הכספים." />
      {sent && <div className="mb-3"><InlineAlert tone="green">{sent}</InlineAlert></div>}
      <OrderForm key={formKey} meta={meta.data} initialWorkshop={params.get('workshop') ?? ''} onSent={(kind) => {
        setSent(`ההזמנה נקלטה וממתינה לאישור של מנהל כספים.${kind === 'REIMBURSEMENT' ? ' את ההחזר תקבלו בשיק בסוף החודש הבא, ותישלח הודעה כשהשיק יהיה מוכן.' : ''} אפשר להזמין הוצאה נוספת.`);
        setFormKey((k) => k + 1);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }} />
      <h2 className="mb-2 mt-6 text-lg font-bold text-slate-900">ההוצאות שהזמנתי</h2>
      {mine.error && <ErrorBlock error={mine.error} onRetry={() => mine.refetch()} />}
      {mine.data && !mine.data.length && <Card><EmptyState title="עדיין לא הזמנתם הוצאות" /></Card>}
      <div className="space-y-3">{mine.data?.map((o) => <OrderCard key={o.id} order={o} />)}</div>
    </>
  );
}

function OrderForm({ meta, initialWorkshop, onSent }: { meta: Meta; initialWorkshop: string; onSent: (kind: string) => void }) {
  const [kind, setKind] = useState(initialWorkshop ? 'VENDOR_ACTIVITY' : '');
  const [f, setF] = useState({
    workshopId: initialWorkshop, subcategoryId: '', amount: '', vendorId: '', newName: '', newContact: '', newPhone: '', details: '', arrangement: '',
    arrangementEmail: '', arrangementNote: '', businessName: '', approvedBy: '', memberId: '', related: initialWorkshop ? 'yes' : '', months: '1', firstMonth: '',
  });
  const [lines, setLines] = useState([{ sessionId: '', amount: '' }]);
  const [files, setFiles] = useState<FileInfo[]>([]);
  const { errors, handlers } = useFieldErrors();
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const usesVendor = kind === 'VENDOR_ACTIVITY' || kind === 'GENERAL';
  const asksRelated = kind === 'REIMBURSEMENT' || kind === 'VOLUNTEER_GRANT';
  const withActivity = kind === 'VENDOR_ACTIVITY' || (asksRelated && f.related === 'yes');
  const activity = meta.activities.find((a) => String(a.id) === f.workshopId);
  const multi = kind === 'VENDOR_ACTIVITY' && (activity?.sessions.length ?? 0) > 1;
  const subcategories = meta.subcategories.filter((s) => s.category === (withActivity ? 'ACTIVITY' : 'GENERAL'));
  const newVendor = f.vendorId === 'new';

  const send = useAction(
    () => api.post('/expense-orders', {
      kind,
      subcategoryId: f.subcategoryId ? Number(f.subcategoryId) : null,
      workshopId: withActivity && f.workshopId ? Number(f.workshopId) : null,
      lines: (multi ? lines : [{ sessionId: '', amount: f.amount }]).map((l) => ({ sessionId: l.sessionId ? Number(l.sessionId) : null, amount: l.amount === '' ? 0 : Number(l.amount) })),
      vendorId: usesVendor && f.vendorId && !newVendor ? Number(f.vendorId) : null,
      newVendor: usesVendor && newVendor ? { name: f.newName, contactName: f.newContact, phone: f.newPhone } : null,
      details: f.details, arrangement: f.arrangement, arrangementEmail: f.arrangementEmail, arrangementNote: f.arrangementNote,
      fileIds: files.map((x) => x.id), businessName: f.businessName, approvedBy: f.approvedBy,
      memberId: f.memberId ? Number(f.memberId) : null, months: Number(f.months) || 1, firstMonth: f.firstMonth,
    }),
    { success: 'ההזמנה נשלחה', onSuccess: () => onSent(kind), ...handlers },
  );
  const lineError = errors.lines ?? Object.entries(errors).find(([k]) => k.startsWith('lines.'))?.[1];
  const needsFile = kind === 'REIMBURSEMENT' || (usesVendor && f.arrangement === 'ATTACHED');

  return (
    <Card className="space-y-4 p-4">
      <Field label="אני מזמין / מבקש / מדווח על" error={errors.kind}>
        <Select value={kind} onChange={(e) => { setKind(e.target.value); setFiles([]); setF((p) => ({ ...p, subcategoryId: '' })); }}>
          <option value="">בחרו</option>
          {Object.entries(meta.kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      {kind && (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {(kind === 'VOLUNTEER_GRANT' || kind === 'ASSISTANCE') && (
              <Field label="החבר" required error={errors.memberId}>
                <Select value={f.memberId} onChange={(e) => set('memberId', e.target.value)}><option value="">בחרו</option>{meta.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
              </Field>
            )}
            {asksRelated && (
              <Field label="האם קשור לפעילות?">
                <Select value={f.related} onChange={(e) => setF((p) => ({ ...p, related: e.target.value, subcategoryId: '', workshopId: '' }))}><option value="">לא</option><option value="yes">כן</option></Select>
              </Field>
            )}
            {withActivity && (
              <Field label="הפעילות" required error={errors.workshopId} hint="פעילות שהסתיימה פתוחה לדיווח עד ה-5 לחודש שאחריה">
                <Select value={f.workshopId} onChange={(e) => { set('workshopId', e.target.value); setLines([{ sessionId: '', amount: '' }]); }}>
                  <option value="">בחרו</option>{meta.activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </Field>
            )}
            {kind !== 'ASSISTANCE' && (
              <Field label={kind === 'VOLUNTEER_GRANT' ? 'תחום ההתנדבות' : 'סוג ההוצאה'} required error={errors.subcategoryId}>
                <Select value={f.subcategoryId} onChange={(e) => set('subcategoryId', e.target.value)}>
                  <option value="">בחרו</option>{subcategories.map((s) => <option key={s.id} value={s.id}>{s.groupName ? `${s.groupName}: ${s.name}` : s.name}</option>)}
                </Select>
              </Field>
            )}
            {!multi && (
              <Field label={usesVendor ? 'סכום כולל מע״מ' : kind === 'ASSISTANCE' ? 'סכום (בחודשי: לכל חודש)' : 'סכום'} required error={lineError} hint={kind === 'VOLUNTEER_GRANT' ? 'בכפולות של 200, עד 3,600' : undefined}>
                <Input ltr type="number" min={0} step={kind === 'VOLUNTEER_GRANT' ? 200 : 0.01} value={f.amount} onChange={(e) => set('amount', e.target.value)} />
              </Field>
            )}
            {kind === 'ASSISTANCE' && (
              <>
                <Field label="מספר חודשים (1 = חד פעמי)" error={errors.months}><Input ltr type="number" min={1} max={36} value={f.months} onChange={(e) => set('months', e.target.value)} /></Field>
                <Field label="חודש ראשון" error={errors.firstMonth} hint="ריק = החודש הבא"><Input type="month" min={todayStr().slice(0, 7)} value={f.firstMonth} onChange={(e) => set('firstMonth', e.target.value)} /></Field>
              </>
            )}
          </div>

          {multi && activity && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">מפגשים וסכומים (כולל מע״מ)</p>
              {lines.map((l, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Select aria-label="מפגש" className="!w-auto" value={l.sessionId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, sessionId: e.target.value } : x)))}>
                    <option value="">בחרו מפגש</option>{activity.sessions.map((s) => <option key={s.id} value={s.id}>{fmtDate(s.date)}</option>)}
                  </Select>
                  <Input ltr aria-label="סכום למפגש" type="number" min={0} className="!w-32" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                  {lines.length > 1 && <Button variant="ghost" aria-label="הסרת מפגש" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>}
                </div>
              ))}
              <Button size="sm" onClick={() => setLines([...lines, { sessionId: '', amount: lines.at(-1)?.amount ?? '' }])}><Plus className="size-4" aria-hidden /> מפגש נוסף</Button>
              {lineError && <p role="alert" className="text-sm text-red-700">{lineError}</p>}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {usesVendor && (
              <Field label="הספק" required error={errors.vendorId}>
                <Select value={f.vendorId} onChange={(e) => set('vendorId', e.target.value)}>
                  <option value="">בחרו</option>{meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}<option value="new">+ ספק חדש</option>
                </Select>
              </Field>
            )}
            {usesVendor && newVendor && (
              <>
                <Field label={kind === 'VENDOR_ACTIVITY' ? 'שם החברה' : 'שם'} required><Input value={f.newName} onChange={(e) => set('newName', e.target.value)} /></Field>
                {kind === 'VENDOR_ACTIVITY' && <Field label="שם איש הקשר" required error={errors['newVendor.contactName']}><Input value={f.newContact} onChange={(e) => set('newContact', e.target.value)} /></Field>}
                <Field label="טלפון" required error={errors['newVendor.phone']}><Input ltr type="tel" value={f.newPhone} onChange={(e) => set('newPhone', e.target.value)} /></Field>
              </>
            )}
            {kind === 'REIMBURSEMENT' && <Field label="שם העסק" required error={errors.businessName}><Input value={f.businessName} onChange={(e) => set('businessName', e.target.value)} /></Field>}
            {(kind === 'REIMBURSEMENT' || kind === 'VOLUNTEER_GRANT') && (
              <Field label="מי אישר" required={kind === 'REIMBURSEMENT'} error={errors.approvedBy}><Input value={f.approvedBy} onChange={(e) => set('approvedBy', e.target.value)} /></Field>
            )}
            <Field label="פירוט / הערות" required={!usesVendor || (kind === 'VENDOR_ACTIVITY' && newVendor)} error={errors.details} className="md:col-span-2"><Textarea value={f.details} onChange={(e) => set('details', e.target.value)} /></Field>
            {usesVendor && (
              <>
                <Field label="הסדר תשלום" required error={errors.arrangement}>
                  <Select value={f.arrangement} onChange={(e) => set('arrangement', e.target.value)}>
                    <option value="">בחרו</option>
                    <option value="ATTACHED">מצורפת חשבונית / קבלה</option>
                    <option value="VENDOR_WILL_SEND">שלחתי לספק מסמך הסדר תשלום, והוא ישלח חשבונית / קבלה במייל לכספים</option>
                  </Select>
                </Field>
                {f.arrangement === 'VENDOR_WILL_SEND' && <Field label="כתובת המייל של הספק" required error={errors.arrangementEmail}><Input ltr type="email" value={f.arrangementEmail} onChange={(e) => set('arrangementEmail', e.target.value)} /></Field>}
                <Field label="הערה להסדר התשלום (רשות)" className="md:col-span-2"><Input value={f.arrangementNote} onChange={(e) => set('arrangementNote', e.target.value)} /></Field>
              </>
            )}
          </div>

          {needsFile && (
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-700">חשבונית / קבלה (חובה)</p>
              {files.map((x) => <p key={x.id} className="text-sm text-slate-600">צורף: {x.name} <button type="button" className="text-red-700 underline" onClick={() => setFiles(files.filter((y) => y.id !== x.id))}>הסרה</button></p>)}
              <UploadButton<FileInfo> path="/expense-orders/uploads" label="צירוף קובץ" onDone={(file) => setFiles((p) => [...p, file])} />
              {errors.fileIds && <p role="alert" className="text-sm text-red-700">{errors.fileIds}</p>}
            </div>
          )}
          <Button variant="primary" loading={send.isPending} onClick={() => send.mutate(undefined)}>שליחה</Button>
        </>
      )}
    </Card>
  );
}
