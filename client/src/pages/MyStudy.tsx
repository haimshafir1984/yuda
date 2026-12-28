import { useState } from 'react';
import { Button, Card, Dialog, Field, InlineAlert, Input } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDate, fmtDateTime } from '../lib/format';

export interface StudyArea {
  balance: number;
  series: { id: number; name: string; year: number }[];
  catalog: { id: number; name: string; type: string; points: number; image: string | null; vendorName: string | null; details: string | null; infoUrl: string | null; blocked: string | null }[];
  vouchers: { id: number; name: string; image: string | null; type: 'LOCAL' | 'PURCHASED' | 'MANUAL'; vendorName: string | null; details: string | null; date: string; validUntil: string | null; maxPerMember: number | null; status: string; redeemedAt: string | null; sentTo: string | null }[];
}
type Voucher = StudyArea['vouchers'][number];
const isActive = (v: Voucher) => v.status === 'PENDING' || v.status === 'DELIVERED';

/** טאב "צא ולמד" בדף האישי: סדרות, יתרה, קטלוג והשוברים שלי */
export default function MyStudy({ area, phone, demoCode, onChange }: { area: StudyArea; phone: string; demoCode: string; onChange: (data: object) => void }) {
  const [choosing, setChoosing] = useState<StudyArea['catalog'][number] | null>(null);
  const [view, setView] = useState<'mine' | 'catalog'>('mine');
  const [openId, setOpenId] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = area.vouchers.find((v) => v.id === openId) ?? null;

  const call = async (path: string, body: object, after: () => void) => {
    setBusy(true);
    setError('');
    try {
      onChange(await api.post<object>(path, { phone, ...body }));
      after();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב');
    } finally {
      setBusy(false);
    }
  };
  const close = () => { setChoosing(null); setOpenId(null); setConfirm(false); setError(''); setNote(''); setCode(''); };

  const list = (items: Voucher[]) => (
    <ul className="divide-y divide-slate-100">
      {items.map((v) => (
        <li key={v.id}>
          <button type="button" className="flex w-full items-center gap-3 p-3 text-start hover:bg-slate-50" onClick={() => { close(); setOpenId(v.id); }}>
            {v.image && <img src={v.image} alt="" className="h-12 w-12 shrink-0 rounded-md object-contain" />}
            <span className="min-w-0">
              <span className="block font-medium text-slate-900">{v.name}</span>
              <span className="text-sm text-slate-600">{v.vendorName ? `${v.vendorName} · ` : ''}{fmtDate(v.date)}{v.status === 'REDEEMED' ? ' · מומש' : v.status === 'EXPIRED' ? ' · פג תוקף' : v.type === 'MANUAL' ? ' · ממתין לתיאום מול הצוות' : ''}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
  const active = area.vouchers.filter(isActive);
  const past = area.vouchers.filter((v) => !isActive(v));

  return (
    <Card>
      <h2 className="border-b border-slate-200 p-4 text-lg font-bold text-slate-900">צא ולמד</h2>
      <div className="space-y-4 p-4">
        <p>יתרת הנקודות שלי: <b className="text-xl">{area.balance}</b></p>
        {!!area.series.length && (
          <div>
            <h3 className="mb-1 font-semibold text-slate-900">הסדרות שלי</h3>
            <ul className="divide-y divide-slate-100 text-sm text-slate-700">{area.series.map((s) => <li key={s.id} className="py-1.5">{s.name} ({s.year})</li>)}</ul>
          </div>
        )}
        <div role="tablist" aria-label="שוברים" className="flex gap-2">
          {([['catalog', 'קטלוג השוברים'], ['mine', 'השוברים שלי']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-full border px-4 py-1.5 text-sm font-medium ${view === k ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{l}</button>
          ))}
        </div>
        {view === 'catalog' && !!area.catalog.length && (
          <div>
            <h3 className="mb-2 font-semibold text-slate-900">קטלוג השוברים</h3>
            <ul className="space-y-2">
              {area.catalog.map((v) => (
                <li key={v.id} className="flex items-start gap-3 rounded-md border border-slate-200 p-3 text-sm">
                  {v.image && <img src={v.image} alt="" className="max-h-24 w-24 shrink-0 rounded-md object-contain" />}
                  <div className="min-w-0 flex-1">
                  <span className="block font-medium text-slate-900">{v.name}</span>
                  <span className="block text-slate-600">{v.vendorName ? `${v.vendorName} · ` : ''}{v.points} נקודות</span>
                  {v.details && <span className="block whitespace-pre-line text-slate-600">{v.details}</span>}
                  {v.infoUrl && <a className="block text-teal-700 underline" href={v.infoUrl} target="_blank" rel="noreferrer">לכל הפרטים והסניפים המכבדים ↗</a>}
                  <Button size="sm" variant="primary" className="mt-2" disabled={!!v.blocked} aria-label={`בחירת ${v.name}`} onClick={() => { close(); setChoosing(v); }}>בחירה</Button>
                  {v.blocked && <span className="ms-2 text-xs text-slate-500">{v.blocked}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {view === 'mine' && <div>
          <h3 className="mb-1 font-semibold text-slate-900">השוברים שלי</h3>
          {active.length ? list(active) : <p className="text-sm text-slate-500">אין שוברים למימוש.</p>}
          {!!past.length && <><h4 className="mt-3 text-sm font-semibold text-slate-600">היסטוריה</h4>{list(past)}</>}
        </div>}
      </div>

      <Dialog open={!!choosing} onOpenChange={(o) => !o && !busy && close()} title="המרת נקודות" description={choosing ? `להמיר ${choosing.points} נקודות עבור "${choosing.name}"?` : ''}
        footer={<><Button variant="primary" loading={busy} disabled={!code.trim()} onClick={() => call('/me/voucher/choose', { voucherId: choosing!.id, code }, close)}>אישור</Button><Button onClick={close} disabled={busy}>ביטול</Button></>}>
        <Field label="קוד אימות" error={error} hint={`בהדגמה הקוד הוא ${demoCode}`}><Input ltr inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      </Dialog>

      <Dialog open={!!open} onOpenChange={(o) => !o && !busy && close()} title={open?.name ?? ''} footer={<Button onClick={close} disabled={busy}>סגירה</Button>}>
        {open && (
          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
            {open.image && <img src={open.image} alt="" className="max-h-32 w-28 shrink-0 rounded-md object-contain" />}
            <div className="min-w-0 flex-1 space-y-2">
            {open.vendorName && <p className="font-semibold">{open.vendorName}</p>}
            {open.details && <p className="whitespace-pre-line">{open.details}</p>}
            {open.validUntil && <p>בתוקף עד {fmtDate(open.validUntil)}</p>}
            {open.maxPerMember !== null && <p>כמות מקסימלית לחבר: {open.maxPerMember}</p>}
            </div>
            </div>
            {open.status === 'REDEEMED' && open.type === 'LOCAL' ? (
              <div className="rounded-lg bg-green-600 p-6 text-center text-white">
                <p className="text-2xl font-bold">השובר מומש בהצלחה!</p>
                <p>{open.name}</p>
                <p>{fmtDateTime(open.redeemedAt!)}</p>
              </div>
            ) : open.type === 'LOCAL' && open.status === 'PENDING' ? (
              confirm ? (
                <div className="space-y-2">
                  <InlineAlert tone="red">שימו לב! לחיצה על אישור תממש את השובר לצמיתות. יש ללחוץ רק בנוכחות הקופאי בבית העסק</InlineAlert>
                  <div className="flex gap-2"><Button variant="primary" loading={busy} onClick={() => call('/me/voucher/redeem', { issueId: open.id }, () => setConfirm(false))}>אישור מימוש</Button><Button onClick={() => setConfirm(false)} disabled={busy}>ביטול</Button></div>
                </div>
              ) : <Button variant="primary" className="w-full" onClick={() => setConfirm(true)}>מימוש שובר (לחיצה ע״י בית העסק בלבד)</Button>
            ) : open.type === 'PURCHASED' ? (
              <div className="space-y-2">
                <p>השובר נשלח למייל {open.sentTo ?? ''}</p>
                <Button loading={busy} onClick={() => call('/me/voucher/resend', { issueId: open.id }, () => setNote('השובר נשלח אליך למייל בהצלחה'))}>שלח לי את השובר שוב למייל</Button>
                {note && <InlineAlert tone="green">{note}</InlineAlert>}
              </div>
            ) : open.type === 'MANUAL' && open.status === 'PENDING' ? <InlineAlert>בקשתך התקבלה! צוות החצר ייצור איתך קשר בימים הקרובים לתיאום ומימוש ההטבה</InlineAlert>
              : <p>{open.status === 'EXPIRED' ? 'תוקף השובר פג' : 'טופל ומומש'}</p>}
            {error && <InlineAlert tone="red">{error}</InlineAlert>}
          </div>
        )}
      </Dialog>
    </Card>
  );
}
