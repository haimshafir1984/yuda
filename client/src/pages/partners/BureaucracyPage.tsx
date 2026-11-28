import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useCan, useEditState } from '../../lib/auth';
import { fmtDate, requestTypeLabel, todayStr } from '../../lib/format';

interface Row {
  id: number; memberId: number; memberName: string; phone: string; subject: string; description: string | null; openedAt: string;
  status: string; outcome: string | null; happeningDate: string | null; open: boolean; sinceLastHappening: boolean;
}
interface Board {
  outcomes: Record<string, string>; items: Row[]; openCount: number; threshold: number | null; overThreshold: boolean;
  lastHappening: string | null; happenings: { workshopId: number; name: string; date: string }[]; openByType: Record<string, number>;
}

export default function BureaucracyPage() {
  const nav = useNavigate();
  const { readOnly } = useEditState();
  const { can } = useAuth();
  const manage = useCan('socialWork', 3);
  const [all, setAll] = useState(false);
  const [marking, setMarking] = useState<Row | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['bureaucracy'], queryFn: () => api.get<Board>('/bureaucracy') });
  const saveLimit = useAction(() => api.put('/bureaucracy/threshold', { threshold: limit ? Number(limit) : null }), { success: 'הסף עודכן', onSuccess: () => setLimit(null) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const rows = d.items.filter((r) => all || r.open);

  const cols: Column<Row>[] = [
    { key: 'm', header: 'החבר', cell: (r) => <div><Link to={`/members/${r.memberId}`} className="font-medium text-teal-700 hover:underline">{r.memberName}</Link><div className="text-xs text-slate-500"><Ltr>{r.phone}</Ltr></div></div> },
    { key: 's', header: 'הפנייה', cell: (r) => <div className="max-w-md whitespace-normal">{can('requests') ? <Link to={`/requests/${r.id}`} className="hover:underline">{r.subject}</Link> : r.subject}{r.description && <div className="text-xs text-slate-500">{r.description}</div>}</div> },
    { key: 'd', header: 'תאריך', cell: (r) => <span>{fmtDate(r.openedAt)} {r.open && r.sinceLastHappening && d.lastHappening && <Badge tone="blue">חדשה מאז ההפנינג</Badge>}</span> },
    { key: 'o', header: 'תוצאה', cell: (r) => (r.outcome ? <Badge tone={r.open ? 'amber' : 'green'}>{d.outcomes[r.outcome]}{r.happeningDate ? ` ${fmtDate(r.happeningDate)}` : ''}</Badge> : <span className="text-slate-500">טרם סומנה</span>) },
    { key: 'a', header: '', cell: (r) => <Button size="sm" disabled={readOnly} onClick={() => setMarking(r)} aria-label={`סימון תוצאה לפנייה של ${r.memberName}`}>סימון</Button> },
  ];

  return (
    <>
      <PageHeader
        title="הפנינג בירוקרטיה"
        subtitle="פניות לסיוע בירוקרטי שנאספות עד לערב. את ההזמנה לחברים שולחים אישית, מחוץ למערכת."
        breadcrumbs={[{ label: 'הפנינג בירוקרטיה' }]}
        actions={can('requests', 2) && <Button variant="primary" onClick={() => nav('/requests/new')}><Plus className="size-4" aria-hidden /> פנייה חדשה</Button>}
      />
      <div className="mb-3 grid gap-3 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm text-slate-500">פניות פתוחות להפנינג</p>
          <p className={`text-3xl font-bold ${d.overThreshold ? 'text-red-700' : 'text-slate-900'}`}>{d.openCount}</p>
          {d.overThreshold && <p className="text-sm text-red-700">הגיעו לסף: כדאי לשקול הפנינג חדש</p>}
          <p className="mt-1 text-xs text-slate-500">{d.lastHappening ? `ההפנינג האחרון: ${fmtDate(d.lastHappening)}` : 'עדיין לא היה הפנינג'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-slate-500">סף לצביעה באדום</p>
          {limit === null ? (
            <div className="flex items-center gap-2">
              <p className="text-lg font-semibold">{d.threshold ?? 'לא הוגדר'}</p>
              {manage && <Button size="sm" onClick={() => setLimit(String(d.threshold ?? ''))}>שינוי</Button>}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Input aria-label="סף פניות" type="number" min={1} className="!w-24" value={limit} onChange={(e) => setLimit(e.target.value)} />
              <Button size="sm" variant="primary" loading={saveLimit.isPending} onClick={() => saveLimit.mutate(undefined)}>שמירה</Button>
              <Button size="sm" onClick={() => setLimit(null)}>ביטול</Button>
            </div>
          )}
        </Card>
        <Card className="p-4 text-sm">
          <p className="text-slate-500">כל הפניות הפתוחות לפי סוג</p>
          <ul>{Object.entries(d.openByType).map(([type, n]) => <li key={type}>{requestTypeLabel[type as keyof typeof requestTypeLabel] ?? type}: <b>{n}</b></li>)}</ul>
          {!Object.keys(d.openByType).length && <p>אין פניות פתוחות.</p>}
        </Card>
      </div>
      <Card>
        <div className="border-b border-slate-200 p-3"><Checkbox label="להציג גם פניות שנסגרו" checked={all} onChange={setAll} /></div>
        <DataTable caption="פניות להפנינג בירוקרטיה" columns={cols} rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין פניות להצגה" />} />
      </Card>
      {marking && <OutcomeDialog row={marking} board={d} onClose={() => setMarking(null)} />}
    </>
  );
}

function OutcomeDialog({ row, board, onClose }: { row: Row; board: Board; onClose: () => void }) {
  const lastPast = board.happenings.find((h) => h.date <= todayStr())?.date ?? '';
  const [outcome, setOutcome] = useState(row.outcome ?? '');
  const [date, setDate] = useState(row.happeningDate ?? lastPast);
  const [error, setError] = useState('');
  const save = useAction(() => api.post(`/bureaucracy/${row.id}/outcome`, { outcome, happeningDate: outcome === 'HANDLED_AT_HAPPENING' ? date || null : null }), {
    success: 'התוצאה נשמרה', silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setError(Object.values(e.fields)[0] ?? e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`תוצאה לפנייה של ${row.memberName}`} footer={<><Button variant="primary" loading={save.isPending} disabled={!outcome} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <Field label="תוצאה" required>
          <Select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">בחרו</option>
            {Object.entries(board.outcomes).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        {outcome === 'HANDLED_AT_HAPPENING' && <Field label="תאריך ההפנינג" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        {outcome === 'MOVED_TO_CONSULTATION' && <InlineAlert tone="blue">את הייעוץ עצמו פותחים באזור <Link className="underline" to={`/plans?new=consultation&member=${row.memberId}&request=${row.id}`}>תכניות אישיות וייעוץ</Link>.</InlineAlert>}
        {error && <InlineAlert tone="red">{error}</InlineAlert>}
      </div>
    </Dialog>
  );
}
