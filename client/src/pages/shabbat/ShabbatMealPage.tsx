import { useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, Link, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Tabs, TabsContent, TabsList, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { Candidate, InvitationRow, MealDetail, invitationLabel, mealStatusLabel } from './shabbat';
import { RemoveButton } from '../../components/Removed';

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-xs text-slate-600">{label}</p>
      <p className="mt-0.5 text-xl font-bold text-slate-900">{value}</p>
    </div>
  );
}

const skipText: Record<string, string> = { ALREADY_INVITED: 'כבר הוזמן', NOT_ACTIVE: 'אינו חבר פעיל', NOT_FOUND: 'לא נמצא' };

/** כרטיס סעודת שבת: פרטים והוצאות, הזמנות ורשימה סופית, וסימון נוכחות אחרי הסעודה */
export default function ShabbatMealPage() {
  const nav = useNavigate();
  const id = Number(useParams().id);
  const canEdit = useCan('workshops');
  const q = useQuery({ queryKey: ['shabbat-meal', id], queryFn: () => api.get<MealDetail>(`/shabbat-meals/${id}`) });
  const [tab, setTab] = useState('invitations');
  const [cancelling, setCancelling] = useState(false);
  const cancel = useAction(() => api.post(`/shabbat-meals/${id}/cancel`), { success: 'הסעודה בוטלה', onSuccess: () => setCancelling(false) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const m = q.data;
  const closed = m.status !== 'PLANNED';

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'סעודות שבת', to: '/shabbat-meals' }, { label: fmtDate(m.date) }]}
        title={<span className="flex flex-wrap items-center gap-3">סעודת שבת, {fmtDate(m.date)} <Badge tone={mealStatusLabel[m.status].tone}>{mealStatusLabel[m.status].text}</Badge></span>}
        actions={<>{m.status === 'PLANNED' && <Button variant="danger" disabled={!canEdit} onClick={() => setCancelling(true)}>ביטול הסעודה</Button>}<RemoveButton kind="shabbat" id={m.id} name={`סעודת שבת ${fmtDate(m.date)}`} onDone={() => nav('/shabbat-meals')} /></>}
      />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="הוזמנו" value={m.counts.invited} />
        <Stat label="אישרו" value={m.counts.confirmed} />
        <Stat label="ממתינים לתשובה" value={m.counts.pending} />
        <Stat label="לא יגיעו" value={m.counts.declined} />
        <Stat label="לא ענו (פג התוקף)" value={m.counts.ignored} />
        <Stat label="השתתפו" value={m.status === 'HELD' ? m.counts.attended : '—'} />
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'invitations', label: 'הזמנות ורשימה סופית' }, { value: 'attendance', label: 'נוכחות אחרי הסעודה' }, { value: 'details', label: 'פרטים והוצאות' }]} />
        <TabsContent value="invitations"><InvitationsTab meal={m} canEdit={canEdit && !closed} /></TabsContent>
        <TabsContent value="attendance"><AttendanceTab meal={m} canEdit={canEdit && m.status !== 'CANCELLED'} /></TabsContent>
        <TabsContent value="details"><DetailsTab meal={m} canEdit={canEdit && m.status !== 'CANCELLED'} /></TabsContent>
      </Tabs>
      <ConfirmDialog
        open={cancelling} onOpenChange={setCancelling} title="לבטל את הסעודה?" confirmLabel="כן, לבטל" loading={cancel.isPending} onConfirm={() => cancel.mutate(undefined)}
        description="אחרי הביטול אי אפשר להזמין חברים, ומי שיפתח את הקישור יראה שהסעודה בוטלה. לא נשלחת הודעה אוטומטית."
      />
    </>
  );
}

// ---------- הזמנות ----------

function InvitationsTab({ meal, canEdit }: { meal: MealDetail; canEdit: boolean }) {
  const [picking, setPicking] = useState(false);
  const [viewing, setViewing] = useState<InvitationRow | null>(null);
  const columns: Column<InvitationRow>[] = [
    { key: 'name', header: 'שם', cell: (r) => <Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.memberName}</Link> },
    { key: 'status', header: 'מצב', cell: (r) => <Badge tone={invitationLabel[r.status].tone}>{invitationLabel[r.status].text}</Badge> },
    { key: 'invited', header: 'הוזמן', cell: (r) => fmtDateTime(r.invitedAt) },
    { key: 'expires', header: 'לאשר עד', cell: (r) => fmtDateTime(r.expiresAt) },
    { key: 'resp', header: 'נענה', cell: (r) => (r.respondedAt ? fmtDateTime(r.respondedAt) : '—') },
    { key: 'view', header: '', cell: (r) => <Button size="sm" onClick={() => setViewing(r)}>צפייה בהזמנה</Button> },
  ];
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <h2 className="font-semibold">רשימה סופית: מי שאישר הגעה ({meal.finalList.length})</h2>
          <Button variant="primary" disabled={!canEdit} onClick={() => setPicking(true)}><Send className="size-4" aria-hidden /> הזמנת חברים</Button>
        </div>
        {meal.finalList.length ? (
          <ul className="flex flex-wrap gap-2 p-3">{meal.finalList.map((r) => <li key={r.id}><Badge tone="green">{r.memberName}</Badge></li>)}</ul>
        ) : <p className="p-3 text-sm text-slate-600">עדיין אף אחד לא אישר.</p>}
      </Card>
      <Card>
        <div className="border-b border-slate-200 p-3"><h2 className="font-semibold">כל ההזמנות</h2></div>
        <DataTable caption="הזמנות לסעודה" columns={columns} rows={meal.invitations} rowKey={(r) => r.id}
          empty={<EmptyState title="עדיין לא נשלחו הזמנות" text="אפשר להזמין בגלים: עשרה עכשיו, ועוד כמה אחרי שעות או למחרת, לפי המקום שהתפנה." />} />
      </Card>
      {picking && <PickDialog meal={meal} onClose={() => setPicking(false)} />}
      {viewing && <InvitationViewDialog invitation={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

interface InvitationMessage { memberName: string; link: string; message: { body: string; subject: string | null; channel: string; toAddress: string | null; status: string; createdAt: string; error: string | null } | null }

/** ההזמנה כפי שנשלחה לחבר: הנוסח עם הקישור האישי, והערוץ והמצב */
function InvitationViewDialog({ invitation, onClose }: { invitation: InvitationRow; onClose: () => void }) {
  const q = useQuery({ queryKey: ['shabbat-invitation-message', invitation.id], queryFn: () => api.get<InvitationMessage>(`/shabbat-meals/invitations/${invitation.id}/message`) });
  const m = q.data?.message;
  const statusText: Record<string, string> = { SENT: 'נשלחה', QUEUED: 'ממתינה לשליחה', FAILED: 'השליחה נכשלה', SKIPPED: 'לא נשלחה: אין לחבר פרטי קשר' };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`ההזמנה של ${invitation.memberName}`} wide footer={<Button onClick={onClose}>סגירה</Button>}>
      {q.isLoading ? <Spinner /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-3 text-sm">
          {m ? (
            <>
              <p className="text-slate-600">{statusText[m.status] ?? m.status}, {m.channel === 'EMAIL' ? 'במייל' : 'ב-SMS'}{m.toAddress ? ` אל ${m.toAddress}` : ''}, {fmtDateTime(m.createdAt)}.</p>
              {m.subject && <p><strong>נושא:</strong> {m.subject}</p>}
              <p className="whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3">{m.body}</p>
              {m.error && <InlineAlert tone="red">{m.error}</InlineAlert>}
            </>
          ) : <InlineAlert tone="amber">לא נמצאה הודעה שנשלחה. ייתכן שתבנית ההודעה כבויה בהגדרות.</InlineAlert>}
          <p>הקישור האישי של {q.data.memberName}: <a className="text-teal-700 underline" href={q.data.link} target="_blank" rel="noreferrer" dir="ltr">{q.data.link}</a></p>
        </div>
      )}
    </Dialog>
  );
}

type SortKey = 'index' | 'days' | 'name';

/** בחירת חברים להזמנה. אפשר למיין לפי המדד (הזמנות חלקי ותק), כדי להזמין קודם את מי שהוזמן פחות */
function PickDialog({ meal, onClose }: { meal: MealDetail; onClose: () => void }) {
  const [sort, setSort] = useState<SortKey>('index');
  const [picked, setPicked] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<{ invited: number; skipped: { memberId: number; reason: string }[] } | null>(null);
  const cand = useQuery({ queryKey: ['shabbat-candidates', meal.id], queryFn: () => api.get<Candidate[]>(`/shabbat-meals/${meal.id}/candidates`) });
  const send = useAction(
    () => api.post<{ invited: number; skipped: { memberId: number; reason: string }[] }>(`/shabbat-meals/${meal.id}/invitations`, { memberIds: picked }),
    { success: (r) => `נשלחו ${r.invited} הזמנות`, onSuccess: (r) => { setResult(r); setPicked([]); } },
  );
  const rows = (cand.data ?? [])
    .filter((c) => !search.trim() || c.name.includes(search.trim()))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'he')
      : sort === 'days' ? (b.daysSinceLastInvite ?? Number.MAX_SAFE_INTEGER) - (a.daysSinceLastInvite ?? Number.MAX_SAFE_INTEGER)
      : a.index - b.index || a.name.localeCompare(b.name, 'he'));
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const columns: Column<Candidate>[] = [
    { key: 'pick', header: 'בחירה', cell: (c) => <input type="checkbox" className="size-4" aria-label={`הזמנת ${c.name}`} checked={picked.includes(c.memberId)} onChange={() => toggle(c.memberId)} /> },
    { key: 'name', header: 'שם', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'last', header: 'הוזמן לאחרונה', cell: (c) => (c.daysSinceLastInvite === null ? 'מעולם לא' : c.daysSinceLastInvite === 0 ? 'היום' : `לפני ${c.daysSinceLastInvite} ימים`) },
    { key: 'count', header: 'הוזמן / השתתף', cell: (c) => `${c.invitedCount} / ${c.attendedCount}` },
    { key: 'index', header: 'מדד הזמנות', cell: (c) => c.index.toFixed(2) },
  ];
  return (
    <Dialog
      open onOpenChange={(o) => !o && onClose()} wide title="הזמנת חברים לסעודה"
      description="מדד ההזמנות הוא מספר הסעודות שהחבר הוזמן אליהן חלקי חודשי החברות. מדד נמוך אומר שהוזמן פחות, וכך אפשר לבחור למי להזמין."
      footer={<><Button onClick={onClose}>סגירה</Button><Button variant="primary" disabled={!picked.length} loading={send.isPending} onClick={() => send.mutate(undefined)}>שליחת הזמנות ({picked.length})</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">נשלחת הודעה עם קישור אישי לכל מוזמן.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="חיפוש לפי שם" className="w-52"><Input value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Field label="מיון" className="w-56">
          <select className="h-10 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="index">מדד הזמנות (נמוך קודם)</option><option value="days">זמן מההזמנה האחרונה (ארוך קודם)</option><option value="name">שם</option>
          </select>
        </Field>
      </div>
      {result && (
        <InlineAlert tone={result.skipped.length ? 'amber' : 'green'}>
          נשלחו {result.invited} הזמנות.{result.skipped.length > 0 && ` לא נשלחו ${result.skipped.length}: ${[...new Set(result.skipped.map((s) => skipText[s.reason] ?? s.reason))].join(', ')}.`}
        </InlineAlert>
      )}
      {cand.isLoading ? <Spinner /> : cand.error ? <ErrorBlock error={cand.error} onRetry={() => cand.refetch()} /> : (
        <DataTable caption="חברים שאפשר להזמין" columns={columns} rows={rows} rowKey={(c) => c.memberId} empty={<EmptyState title="אין חברים להזמנה" text="כל החברים הפעילים כבר הוזמנו." />} />
      )}
    </Dialog>
  );
}

// ---------- נוכחות ----------

function AttendanceTab({ meal, canEdit }: { meal: MealDetail; canEdit: boolean }) {
  const initial = () => meal.invitations.filter((i) => (i.attended === null ? i.status === 'CONFIRMED' : i.attended)).map((i) => i.memberId);
  const [came, setCame] = useState<number[]>(initial);
  useEffect(() => setCame(initial()), [meal.invitations.map((i) => `${i.id}:${i.attended}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => api.put(`/shabbat-meals/${meal.id}/attendance`, { attendedMemberIds: came }), { success: 'הנוכחות נשמרה' });
  const toggle = (id: number) => setCame((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const columns: Column<InvitationRow>[] = [
    { key: 'came', header: 'הגיע', cell: (r) => <input type="checkbox" className="size-4" disabled={!canEdit} aria-label={`${r.memberName} הגיע`} checked={came.includes(r.memberId)} onChange={() => toggle(r.memberId)} /> },
    { key: 'name', header: 'שם', cell: (r) => <Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.memberName}</Link> },
    { key: 'status', header: 'מצב ההזמנה', cell: (r) => <Badge tone={invitationLabel[r.status].tone}>{invitationLabel[r.status].text}</Badge> },
  ];
  return (
    <Card>
      <InlineAlert tone="blue">הסעודה בשבת, ולכן לא מסמנים נוכחות בזמן האירוע. אחרי הסעודה מסמנים מי הגיע מבין המוזמנים. הסימון נשמר בכרטיס הסעודה ובכרטיס החבר.</InlineAlert>
      <DataTable caption="נוכחות בסעודה" columns={columns} rows={meal.invitations} rowKey={(r) => r.id} empty={<EmptyState title="אין מוזמנים" text="קודם מזמינים חברים." />} />
      {meal.invitations.length > 0 && (
        <div className="flex justify-end border-t border-slate-200 p-3">
          <Button variant="primary" disabled={!canEdit} loading={save.isPending} onClick={() => save.mutate(undefined)}>{meal.status === 'HELD' ? 'עדכון נוכחות' : 'שמירה וסימון הסעודה כהתקיימה'}</Button>
        </div>
      )}
    </Card>
  );
}

// ---------- פרטים והוצאות ----------

function DetailsTab({ meal, canEdit }: { meal: MealDetail; canEdit: boolean }) {
  const [date, setDate] = useState(meal.date);
  const [text, setText] = useState(meal.invitationText ?? '');
  const [days, setDays] = useState(String(meal.responseDays));
  const [amount, setAmount] = useState(meal.expensesAmount === null ? '' : String(meal.expensesAmount));
  const [note, setNote] = useState(meal.expensesNote ?? '');
  const [notes, setNotes] = useState(meal.notes ?? '');
  const meta = useQuery({ queryKey: ['shabbat-meta'], queryFn: () => api.get<{ defaultText: string }>('/shabbat-meals/meta') });
  const save = useAction(
    () => api.put(`/shabbat-meals/${meal.id}`, { date, invitationText: text.trim() || null, responseDays: Number(days), expensesAmount: amount === '' ? null : Number(amount), expensesNote: note.trim() || null, notes: notes.trim() || null }),
    { success: 'נשמר' },
  );
  return (
    <Card className="space-y-3 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="תאריך"><Input type="date" disabled={!canEdit} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="תוך כמה ימים צריך לאשר" hint="חל על הזמנות שיישלחו מעכשיו."><Input type="number" min={1} max={14} disabled={!canEdit} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
      </div>
      <Field label="נוסח ההזמנה" hint={`ריק = נוסח ברירת המחדל: ${meta.data?.defaultText ?? ''}`}><Textarea rows={4} disabled={!canEdit} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="הוצאות (ש״ח)"><Input type="number" min={0} disabled={!canEdit} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="פירוט ההוצאות"><Input disabled={!canEdit} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <InlineAlert tone="blue">ההוצאות נרשמות כאן בסכום כולל. חיבור להזמנות הוצאה ולמודול הכספים עוד לא נבנה.</InlineAlert>
      <Field label="הערות"><Textarea rows={2} disabled={!canEdit} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="flex justify-end"><Button variant="primary" disabled={!canEdit} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></div>
    </Card>
  );
}
