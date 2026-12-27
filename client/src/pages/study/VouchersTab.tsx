import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Select, Spinner, Textarea } from '../../components/ui';
import { UploadButton, uploadFile } from '../../components/FileUpload';
import { api, ApiError } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney } from '../../lib/format';

type VoucherType = 'LOCAL' | 'PURCHASED' | 'MANUAL';
const typeLabel: Record<VoucherType, string> = { LOCAL: 'שובר בית עסק', PURCHASED: 'שובר קנוי', MANUAL: 'הטבה בטיפול ידני' };
const voucherStatus: Record<string, { text: string; tone: 'green' | 'gray' | 'amber' }> = {
  ACTIVE: { text: 'פעיל', tone: 'green' }, SOLD_OUT: { text: 'נגמר המלאי', tone: 'amber' }, STOPPED: { text: 'הופסק', tone: 'gray' }, EXPIRED: { text: 'פג תוקף', tone: 'gray' },
};
export const issueStatusLabel: Record<string, string> = { PENDING: 'ממתין', DELIVERED: 'נשלח לחבר', REDEEMED: 'מומש', EXPIRED: 'פג תוקף', CANCELLED: 'בוטל' };

interface Voucher {
  id: number; name: string; type: VoucherType; points: number; vendorId: number | null; vendorName: string | null; cashValue: number | null; details: string | null; infoUrl: string | null;
  validUntil: string | null; initialStock: number | null; maxPerMember: number | null; stopped: boolean; stock: number | null; status: string; issued: number; codesTotal: number;
  image: string | null; codesList: { id: number; code: string; used: boolean; boughtBy: string | null; boughtAt: string | null }[];
}
interface Issue { id: number; memberId: number; memberName: string; voucher: string; type: VoucherType; points: number; date: string; status: string; redeemedAt: string | null; handlingNote: string | null }
interface Catalog { vouchers: Voucher[]; issues: Issue[]; vendors: { id: number; name: string }[] }

const num = (v: string) => (v === '' ? null : Number(v));
const str = (v: number | string | null) => (v === null ? '' : String(v));

function VoucherDialog({ voucher, vendors, onClose }: { voucher: Voucher | null; vendors: Catalog['vendors']; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: voucher?.name ?? '', type: (voucher?.type ?? 'PURCHASED') as VoucherType, points: str(voucher?.points ?? null), vendorId: str(voucher?.vendorId ?? null), cashValue: str(voucher?.cashValue ?? null),
    details: voucher?.details ?? '', infoUrl: voucher?.infoUrl ?? '', validUntil: voucher?.validUntil ?? '', initialStock: str(voucher?.initialStock ?? null), maxPerMember: str(voucher?.maxPerMember ?? null), stopped: voucher?.stopped ?? false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState('');
  const [newImage, setNewImage] = useState<File | null>(null);
  const removeImage = useAction(() => api.del(`/study/vouchers/${voucher!.id}/image`), { success: 'התמונה הוסרה', onSuccess: () => qc.invalidateQueries({ queryKey: ['study'] }) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const refresh = () => qc.invalidateQueries({ queryKey: ['study'] });
  const save = useAction(
    () => {
      const body = {
        ...f, points: Number(f.points) || 0, vendorId: f.type === 'LOCAL' ? num(f.vendorId) : null, cashValue: f.type === 'LOCAL' ? num(f.cashValue) : null,
        initialStock: f.type === 'PURCHASED' ? null : num(f.initialStock), maxPerMember: num(f.maxPerMember), validUntil: f.validUntil || null,
      };
      return voucher ? api.put(`/study/vouchers/${voucher.id}`, body) : api.post<Catalog>('/study/vouchers', body);
    },
    {
      success: 'השובר נשמר', silentCodes: ['VALIDATION'], onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields),
      onSuccess: async (res: unknown) => {
        // שובר חדש עם תמונה שנבחרה: מעלים אותה אחרי היצירה
        const created = !voucher && newImage ? (res as Catalog).vouchers.reduce((a, b) => (b.id > a.id ? b : a)) : null;
        if (created && newImage) await uploadFile(`/study/vouchers/${created.id}/image`, newImage).catch(() => undefined);
        refresh(); onClose();
      },
    },
  );
  const addCodes = useAction(() => api.post(`/study/vouchers/${voucher!.id}/codes`, { codes }), { success: 'הקודים נוספו', onSuccess: () => { setCodes(''); refresh(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={voucher ? voucher.name : 'שובר חדש'}
      footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="שם השובר" required error={errors.name}><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="סוג שובר" required error={errors.type}><Select value={f.type} onChange={set('type')}>{Object.entries(typeLabel).filter(([k]) => k !== 'LOCAL' || voucher?.type === 'LOCAL').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="עלות בנקודות" required error={errors.points}><Input type="number" min={1} value={f.points} onChange={set('points')} /></Field>
        {f.type === 'LOCAL' && (
          <>
            <Field label="בית העסק" required error={errors.vendorId} hint="מוגדר כספק"><Select value={f.vendorId} onChange={set('vendorId')}><option value="">בחירה</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
            <Field label="סכום לתשלום לבית העסק (ש״ח)" required error={errors.cashValue}><Input type="number" min={0} value={f.cashValue} onChange={set('cashValue')} /></Field>
          </>
        )}
        {f.type !== 'PURCHASED' && <Field label="מלאי התחלתי" required error={errors.initialStock}><Input type="number" min={0} value={f.initialStock} onChange={set('initialStock')} /></Field>}
        <Field label="כמות מקסימלית לחבר"><Input type="number" min={1} value={f.maxPerMember} onChange={set('maxPerMember')} /></Field>
        <Field label="תוקף (תאריך אחרון למימוש)"><Input type="date" value={f.validUntil} onChange={set('validUntil')} /></Field>
        {f.type === 'PURCHASED' && <Field label="קישור לעמוד המידע" error={errors.infoUrl}><Input ltr value={f.infoUrl} onChange={set('infoUrl')} /></Field>}
      </div>
      <div className="mt-3 space-y-2">
        <p className="text-sm font-medium text-slate-700">תמונה</p>
        {voucher?.image && <img src={`/api${voucher.image}`} alt={`תמונת ${voucher.name}`} className="max-h-40 rounded-md border border-slate-200" />}
        {voucher ? (
          <div className="flex flex-wrap items-start gap-2">
            <UploadButton path={`/study/vouchers/${voucher.id}/image`} accept="image/png,image/jpeg" label={voucher.image ? 'החלפת תמונה' : 'העלאת תמונה'} onDone={refresh} />
            {voucher.image && <Button size="sm" variant="ghost" loading={removeImage.isPending} onClick={() => removeImage.mutate(undefined)}>הסרה</Button>}
          </div>
        ) : (
          <div className="text-sm"><input type="file" accept="image/png,image/jpeg" aria-label="תמונת השובר" onChange={(e) => setNewImage(e.target.files?.[0] ?? null)} />{newImage && <span className="ms-2 text-slate-500">{newImage.name}</span>}</div>
        )}
      </div>
      <Field label={f.type === 'PURCHASED' ? 'הערות פנימיות' : 'תנאי מימוש (מוצג לחבר)'}><Textarea className="min-h-16" value={f.details} onChange={set('details')} /></Field>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.stopped} onChange={(e) => setF({ ...f, stopped: e.target.checked })} />הופסק ידנית (לא מוצג לחברים)</label>
      {f.type === 'PURCHASED' && (voucher ? (
        <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
          <h4 className="text-sm font-semibold">שוברים שנרכשו</h4>
          <p className="text-sm">קודים פנויים: <b>{voucher.stock}</b> מתוך {voucher.codesTotal}</p>
          {!!voucher.codesList.length && (
            <ul dir="ltr" className="max-h-48 space-y-0.5 overflow-auto rounded-md border border-slate-200 p-2 text-sm" aria-label="רשימת הקודים">
              {voucher.codesList.map((c) => <li key={c.id} className={c.used ? 'text-slate-400 line-through' : ''}>{c.code}{c.used && <span dir="rtl" className="ms-2 text-xs no-underline">(נרכש{c.boughtBy ? ` על ידי ${c.boughtBy}` : ''}{c.boughtAt ? ` ב-${fmtDate(c.boughtAt)}` : ''})</span>}</li>)}
            </ul>
          )}
          <Field label="הוספת קודים או קישורים, אחד בכל שורה"><Textarea dir="ltr" className="min-h-24" value={codes} onChange={(e) => setCodes(e.target.value)} /></Field>
          <Button disabled={!codes.trim()} loading={addCodes.isPending} onClick={() => addCodes.mutate(undefined)}>הוסף למלאי</Button>
        </div>
      ) : <InlineAlert>את הקודים מדביקים אחרי שמירת השובר, בעריכה שלו.</InlineAlert>)}
    </Dialog>
  );
}

interface Settlement {
  rows: { id: number; vendorId: number; vendorName: string; voucher: string; memberName: string; redeemed: string; amount: number; paid: boolean }[];
  total: number; amount: number; vendors: { id: number; name: string }[];
  payments: { id: number; vendorName: string; fromDate: string; toDate: string; count: number; amount: number; paidDate: string; method: string }[];
}
const methodLabel: Record<string, string> = { TRANSFER: 'העברה', CHECK: 'צ׳ק', CASH: 'מזומן' };

function SettlementSection({ canPay }: { canPay: boolean }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState({ vendorId: '', from: '', to: '', paid: 'no' });
  const [marked, setMarked] = useState<number[]>([]);
  const [pay, setPay] = useState({ amount: '', paidDate: '', method: 'TRANSFER' });
  const q = useQuery({ queryKey: ['study', 'settlement', filter], queryFn: () => api.get<Settlement>('/study/voucher-payments', filter) });
  const close = useAction(() => api.post('/study/voucher-payments', { issueIds: marked, amount: Number(pay.amount), paidDate: pay.paidDate, method: pay.method }), {
    success: 'ההתחשבנות נסגרה ונרשמה כהוצאה', onSuccess: () => { setMarked([]); setPay({ ...pay, amount: '' }); qc.invalidateQueries({ queryKey: ['study'] }); },
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const chosen = d.rows.filter((r) => marked.includes(r.id));
  const set = (k: keyof typeof filter) => (e: { target: { value: string } }) => { setMarked([]); setFilter({ ...filter, [k]: e.target.value }); };
  const toggle = (ids: number[]) => { setMarked(ids); setPay({ ...pay, amount: String(d.rows.filter((r) => ids.includes(r.id)).reduce((n, r) => n + r.amount, 0) || '') }); };
  return (
    <Card className="space-y-3 p-4">
      <h3 className="text-sm font-semibold">התחשבנות עם בתי עסק</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="בית עסק"><Select value={filter.vendorId} onChange={set('vendorId')}><option value="">הכל</option>{d.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
        <Field label="מומש מתאריך"><Input type="date" value={filter.from} onChange={set('from')} /></Field>
        <Field label="עד תאריך"><Input type="date" value={filter.to} onChange={set('to')} /></Field>
        <Field label="סטטוס"><Select value={filter.paid} onChange={set('paid')}><option value="no">טרם שולם</option><option value="yes">שולם</option><option value="">הכל</option></Select></Field>
      </div>
      <p className="text-sm">מומשו בתקופה: <b>{d.total}</b> · לתשלום: <b>{fmtMoney(d.amount)}</b></p>
      <table className="w-full text-sm"><tbody>{d.rows.map((r) => (
        <tr key={r.id} className="border-b border-slate-100">
          <td className="py-1">{canPay && !r.paid && <input type="checkbox" aria-label={`סימון ${r.voucher} של ${r.memberName}`} checked={marked.includes(r.id)} onChange={(e) => toggle(e.target.checked ? [...marked, r.id] : marked.filter((i) => i !== r.id))} />}</td>
          <td>{r.vendorName}</td><td>{r.voucher}</td><td>{r.memberName}</td><td>{fmtDate(r.redeemed)}</td><td>{fmtMoney(r.amount)}</td><td>{r.paid ? 'שולם' : 'טרם שולם'}</td>
        </tr>
      ))}</tbody></table>
      {!d.rows.length && <p className="text-sm text-slate-500">אין שוברים שמומשו לפי הסינון.</p>}
      {canPay && !!marked.length && (
        <div className="grid items-end gap-3 border-t border-slate-200 pt-3 sm:grid-cols-4">
          <Field label={`סכום ששולם (${chosen.length} שוברים)`}><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="תאריך התשלום"><Input type="date" value={pay.paidDate} onChange={(e) => setPay({ ...pay, paidDate: e.target.value })} /></Field>
          <Field label="אופן התשלום"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{Object.entries(methodLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Button variant="primary" disabled={!pay.amount || !pay.paidDate} loading={close.isPending} onClick={() => close.mutate(undefined)}>סגור התחשבנות וסמן כשולם</Button>
        </div>
      )}
      {!!d.payments.length && <ul className="border-t border-slate-200 pt-2 text-sm text-slate-600">{d.payments.map((p) => <li key={p.id}>{fmtDate(p.paidDate)} · {p.vendorName}: {p.count} שוברים, {fmtMoney(p.amount)} ({methodLabel[p.method]})</li>)}</ul>}
    </Card>
  );
}

export default function VouchersTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['study', 'vouchers'], queryFn: () => api.get<Catalog>('/study/vouchers') });
  const seesFinance = useCan('finance', 1);
  const canPay = useCan('finance');
  const [editing, setEditing] = useState<Voucher | 'new' | null>(null);
  const [handling, setHandling] = useState<{ issue: Issue; action: 'handled' | 'cancel' } | null>(null);
  const [note, setNote] = useState('');
  const handle = useAction(() => api.post(`/study/voucher-issues/${handling!.issue.id}/${handling!.action}`, { note }), {
    success: 'נשמר', onSuccess: () => { setHandling(null); setNote(''); qc.invalidateQueries({ queryKey: ['study'] }); qc.invalidateQueries({ queryKey: ['home'] }); },
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const catalog = q.data;
  const current = editing === 'new' || editing === null ? null : catalog.vouchers.find((v) => v.id === editing.id) ?? null;
  const cols: Column<Voucher>[] = [
    { key: 'n', header: 'שובר', cell: (v) => (canEdit ? <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setEditing(v)}>{v.name}</button> : v.name) },
    { key: 't', header: 'סוג', cell: (v) => typeLabel[v.type] + (v.vendorName ? ` · ${v.vendorName}` : '') },
    { key: 'p', header: 'נקודות', cell: (v) => v.points },
    { key: 'st', header: 'מלאי', cell: (v) => v.stock ?? '—' },
    { key: 'i', header: 'הומרו', cell: (v) => v.issued },
    { key: 's', header: 'סטטוס', cell: (v) => <Badge tone={voucherStatus[v.status].tone}>{voucherStatus[v.status].text}</Badge> },
  ];
  const issueCols: Column<Issue>[] = [
    { key: 'd', header: 'תאריך', cell: (i) => fmtDate(i.date) },
    { key: 'm', header: 'חבר', cell: (i) => i.memberName },
    { key: 'v', header: 'שובר', cell: (i) => i.voucher },
    { key: 'p', header: 'נקודות', cell: (i) => i.points },
    { key: 's', header: 'סטטוס', cell: (i) => <span>{i.type === 'MANUAL' && i.status === 'PENDING' ? <Badge tone="amber">ממתין לטיפול הצוות</Badge> : issueStatusLabel[i.status]}{i.handlingNote && <span className="block text-xs text-slate-500">{i.handlingNote}</span>}</span> },
    { key: 'a', header: '', cell: (i) => canEdit && i.type === 'MANUAL' && i.status === 'PENDING' && (
      <span className="flex gap-2"><Button size="sm" variant="primary" onClick={() => { setNote(''); setHandling({ issue: i, action: 'handled' }); }}>סמן כטופל</Button><Button size="sm" onClick={() => { setNote(''); setHandling({ issue: i, action: 'cancel' }); }}>בטל והחזר נקודות</Button></span>
    ) },
  ];
  return (
    <div className="space-y-4">
      {canEdit && <div className="flex justify-end"><Button variant="primary" onClick={() => setEditing('new')}>שובר חדש</Button></div>}
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">קטלוג השוברים</h3><DataTable caption="קטלוג השוברים" columns={cols} rows={catalog.vouchers} rowKey={(v) => v.id} empty={<EmptyState title="עוד אין שוברים" />} /></Card>
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">שוברים שהונפקו</h3><DataTable caption="שוברים שהונפקו" columns={issueCols} rows={catalog.issues} rowKey={(i) => i.id} empty={<EmptyState title="עוד לא הומרו נקודות" />} /></Card>
      {seesFinance && catalog.vouchers.some((v) => v.type === 'LOCAL') && <SettlementSection canPay={canPay} />}
      {editing !== null && <VoucherDialog key={current?.id ?? 'new'} voucher={current} vendors={catalog.vendors} onClose={() => setEditing(null)} />}
      {handling && (
        <Dialog open onOpenChange={(o) => !o && setHandling(null)} title={handling.action === 'handled' ? 'ההטבה טופלה' : 'ביטול ההטבה והחזרת הנקודות'}
          footer={<><Button onClick={() => setHandling(null)}>סגירה</Button><Button variant="primary" loading={handle.isPending} onClick={() => handle.mutate(undefined)}>אישור</Button></>}>
          <Field label="תיעוד הטיפול" hint="למשל: סכום שהוצא, פרטי הזמנה, תאריך תיאום"><Textarea className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Dialog>
      )}
    </div>
  );
}
