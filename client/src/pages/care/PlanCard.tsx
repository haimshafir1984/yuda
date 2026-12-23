import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus, Rocket } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, ConfirmDialog, Dialog, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea, MemberCardLink } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';
import { maritalLabel } from '../../lib/format';
import { CareMeta, EntriesTable, EntryDialog, PlanFull, ReferralsCard, TimelineTable, needText, planTone, responseText, useCareMeta } from './careShared';

type Pick = { code: string; detail: string };

/** בחירה מרובה עם פירוט קצר ליד כל תחום שנבחר */
function DetailedPicker({ groups, value, onChange, required }: { groups: { title: string; items: Record<string, string> }[]; value: Pick[]; onChange: (v: Pick[]) => void; required?: string }) {
  const find = (code: string) => value.find((v) => v.code === code);
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <fieldset key={g.title || 'top'}>
          {g.title && <legend className="mb-1 text-sm font-semibold text-slate-700">{g.title}</legend>}
          <div className="space-y-2">
            {Object.entries(g.items).map(([code, label]) => {
              const chosen = find(code);
              return (
                <div key={code} className="flex flex-wrap items-center gap-2">
                  <span className="w-64"><Checkbox label={code === required ? <>{label} <span className="text-red-600" aria-hidden>*</span><span className="sr-only">(חובה)</span></> : label} checked={!!chosen} onChange={(c) => onChange(c ? [...value, { code, detail: '' }] : value.filter((v) => v.code !== code))} /></span>
                  {chosen && <Input aria-label={`פירוט: ${label}`} placeholder="פירוט קצר (חובה)" required className="min-w-56 flex-1" value={chosen.detail} onChange={(e) => onChange(value.map((v) => (v.code === code ? { ...v, detail: e.target.value } : v)))} />}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function BuildForm({ p, meta, onDone }: { p: PlanFull; meta: CareMeta; onDone: () => void }) {
  const [f, setF] = useState({ background: p.background ?? '', needs: p.needs, externalCurrent: p.externalCurrent, responses: p.responses });
  const [error, setError] = useState('');
  const save = useAction(() => api.put(`/plans/${p.id}`, f), { success: 'בניית התכנית נשמרה', silentCodes: ['VALIDATION'], onSuccess: onDone, onError: (e: ApiError) => setError(Object.values(e.fields)[0] ?? e.message) });
  const responseGroups = [...meta.responseGroups, { title: 'תיווך / הפניה למענים חיצוניים', items: Object.fromEntries(Object.entries(meta.externalTypes).map(([k, l]) => [`REF:${k}`, l])) }];
  const setExt = (i: number, patch: Partial<PlanFull['externalCurrent'][number]>) => setF({ ...f, externalCurrent: f.externalCurrent.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <Card className="space-y-5 p-5">
      <Field label="רקע" required hint="חובה לפני ההתנעה"><Textarea className="min-h-24" value={f.background} onChange={(e) => setF({ ...f, background: e.target.value })} /></Field>
      <div><h3 className="mb-2 font-semibold text-slate-900">הצרכים של החבר</h3><DetailedPicker groups={meta.needGroups} value={f.needs} onChange={(needs) => setF({ ...f, needs })} /></div>
      <div>
        <h3 className="mb-2 font-semibold text-slate-900">מענים חיצוניים שהוא מקבל כיום</h3>
        <div className="space-y-2">
          {f.externalCurrent.map((x, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Field label="סוג המענה" className="w-52"><Select value={x.type} onChange={(e) => setExt(i, { type: e.target.value })}>{Object.entries(meta.externalTypes).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label="הגורם" className="w-44"><Select value={x.provider} onChange={(e) => setExt(i, { provider: e.target.value })}>{Object.entries(meta.externalProviders).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label="פירוט המענה" className="min-w-52 flex-1"><Input placeholder="איזה מענה בדיוק" value={x.detail} onChange={(e) => setExt(i, { detail: e.target.value })} /></Field>
              <Button size="sm" onClick={() => setF({ ...f, externalCurrent: f.externalCurrent.filter((_, j) => j !== i) })}>הסרה</Button>
            </div>
          ))}
          <Button size="sm" onClick={() => setF({ ...f, externalCurrent: [...f.externalCurrent, { type: Object.keys(meta.externalTypes)[0], provider: Object.keys(meta.externalProviders)[0], detail: '' }] })}><Plus className="size-4" aria-hidden /> הוסף מענה</Button>
        </div>
      </div>
      <div><h3 className="mb-2 font-semibold text-slate-900">המענים שיקבל בחצר</h3><DetailedPicker groups={responseGroups} value={f.responses} onChange={(responses) => setF({ ...f, responses })} required={meta.alwaysResponse} /><p className="mt-2 text-xs text-slate-500">ליווי עו״ס (*) הוא מענה חובה. רקע ופירוט קצר ליד כל צורך וכל מענה שסומנו הם חובה, ובלעדיהם אי אפשר להתניע את התכנית. עד ההתנעה אפשר לשמור טיוטה.</p></div>
      {error && <InlineAlert tone="red">{error}</InlineAlert>}
      <div className="flex gap-2"><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onDone} disabled={save.isPending}>ביטול</Button></div>
    </Card>
  );
}

/** מימוש ליווי עו״ס: כל ההתערבויות מצטברות כאן, מתחת לכותרות משנה לפי הקטגוריה */
function SwSections({ p, meta }: { p: PlanFull; meta: CareMeta }) {
  const sections = Object.entries(meta.swSections).filter(([k]) => p.realization.swSections[k]?.length);
  if (!sections.length) return <span className="text-slate-400">עדיין אין</span>;
  return (
    <div className="space-y-3">
      {sections.map(([k, label]) => (
        <div key={k}>
          <h4 className="mb-0.5 text-xs font-semibold text-slate-600">ליווי אישי ע״י עו״ס - {label}</h4>
          <ul className="space-y-0.5">{p.realization.swSections[k].map((i, n) => <li key={n}>{fmtDate(i.date)}: {i.text}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

/** טבלה: בצד ימין בניית התכנית, ובצד שמאל המימוש שנבנה בהדרגה */
function PlanAndRealization({ p, meta }: { p: PlanFull; meta: CareMeta }) {
  const r = p.realization;
  return (
    <div className="space-y-4">
      {r.timeline && (
        <Card className="p-4">
          <div className="mb-1 flex justify-between text-sm text-slate-700"><span>עברו {r.timeline.elapsedDays} ימים מתוך {r.timeline.totalDays}</span><span>{r.timeline.percent}%</span></div>
          <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={r.timeline.percent} aria-valuemin={0} aria-valuemax={100} aria-label="כמה זמן עבר מהתכנית"><div className="h-full bg-teal-600" style={{ width: `${r.timeline.percent}%` }} /></div>
        </Card>
      )}
      <Card className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600"><th className="w-1/2 p-3 text-start">בניית התכנית</th><th className="w-1/2 p-3 text-start">המימוש בפועל</th></tr></thead>
          <tbody>
            {p.needs.map((n) => (
              <tr key={n.code} className="border-b border-slate-100 align-top">
                <td className="p-3"><Badge tone="blue">צורך</Badge> <b>{needText(meta, n.code)}</b>{n.detail && <span className="block text-slate-600">{n.detail}</span>}</td>
                <td className="p-3 text-slate-400" aria-label="אין מימוש מול צרכים">—</td>
              </tr>
            ))}
            {/* ליווי עו"ס הוא המענה הראשון, ואחריו שאר המענים */}
            {[...p.responses].sort((a, b) => Number(b.code === meta.alwaysResponse) - Number(a.code === meta.alwaysResponse)).map((x) => (
              <tr key={x.code} className="border-b border-slate-100 align-top">
                <td className="p-3"><Badge tone="teal">מענה</Badge> <b>{responseText(meta, x.code)}</b>{x.detail && <span className="block text-slate-600">{x.detail}</span>}</td>
                <td className="p-3">
                  {x.code === meta.alwaysResponse ? <SwSections p={p} meta={meta} /> : (r.byResponse[x.code] ?? []).length ? (
                    <ul className="space-y-0.5">{r.byResponse[x.code].slice(0, 8).map((i, k) => <li key={k}>{fmtDate(i.date)}: {i.text}</li>)}{r.byResponse[x.code].length > 8 && <li className="text-slate-500">ועוד {r.byResponse[x.code].length - 8}</li>}</ul>
                  ) : <span className="text-slate-400">עדיין אין</span>}
                </td>
              </tr>
            ))}
            {Object.entries(r.byResponse).filter(([code, list]) => list.length && !p.responses.some((x) => x.code === code)).map(([code, list]) => (
              <tr key={code} className="border-b border-slate-100 align-top">
                <td className="p-3"><Badge tone="gray">מענה שלא תוכנן</Badge> <b>{responseText(meta, code)}</b></td>
                <td className="p-3"><ul className="space-y-0.5">{list.slice(0, 8).map((i, k) => <li key={k}>{fmtDate(i.date)}: {i.text}</li>)}</ul></td>
              </tr>
            ))}
            {r.activities.length > 0 && (
              <tr className="border-b border-slate-100 align-top">
                <td className="p-3"><Badge tone="gray">פעילות לא מתועדת</Badge></td>
                <td className="p-3"><ul className="space-y-0.5">{r.activities.map((a, k) => <li key={k}>{fmtDate(a.date)}: {meta.activityTypes[a.type] ?? a.type}{a.text ? ` (${a.text})` : ''}</li>)}</ul></td>
              </tr>
            )}
            {r.successfulReferrals.map((x) => <tr key={x.id} className="border-b border-slate-100"><td className="p-3 text-slate-500">הפניה לגורם חיצוני</td><td className="p-3"><Badge tone="green">הקישור הצליח</Badge> {x.orgName}</td></tr>)}
            {!p.needs.length && !p.responses.length && !r.activities.length && <tr><td className="p-3 text-slate-500" colSpan={2}>התכנית עדיין לא נבנתה.</td></tr>}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-slate-500">סדנאות, אירועים, טיפול וגישור שהחבר רשום או השתתף בהם משתבצים אוטומטית. פעילות לא מתועדת מוסיפים ידנית בטאב הליווי.</p>
    </div>
  );
}

/** רקע וסיכום: הפרטים שוב במקום אחד, הרקע, המענים החיצוניים והסיכום */
function BackgroundTab({ p, meta }: { p: PlanFull; meta: CareMeta }) {
  const finished = p.status === 'FINISHED';
  const cells: [string, React.ReactNode][] = [
    ['שם החבר', <>{p.memberName} <MemberCardLink id={p.memberId} /></>],
    ['גיל', p.memberAge ?? '—'],
    ['מצב משפחתי', p.memberMaritalStatus ? maritalLabel[p.memberMaritalStatus] ?? p.memberMaritalStatus : '—'],
    ['סטטוס התכנית', <Badge key="s" tone={planTone(p.status)}>{meta.planStatus[p.status]}</Badge>],
    ['שם העו״סית', p.socialWorker],
    ['פתיחת כרטיס התכנית', fmtDate(p.createdAt)],
    ['התנעת התכנית', p.startedAt ? fmtDate(p.startedAt) : '—'],
    finished ? ['תאריך הסיום בפועל', fmtDate(p.endedAt) || '—'] : ['משך התכנית', 'התכנית תימשך שנה מרגע ההתנעה'],
  ];
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cells.map(([label, value]) => <div key={label}><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-0.5 text-sm text-slate-900">{value}</dd></div>)}
        </dl>
      </Card>
      <Card className="p-5"><h2 className="mb-2 font-semibold text-slate-900">רקע</h2><p className="whitespace-pre-line text-sm">{p.background ?? '—'}</p></Card>
      <Card className="p-5">
        <h2 className="mb-2 font-semibold text-slate-900">מענים חיצוניים שהוא מקבל כיום</h2>
        {p.externalCurrent.length ? <ul className="space-y-1 text-sm">{p.externalCurrent.map((x, i) => <li key={i}>{meta.externalTypes[x.type]} ({meta.externalProviders[x.provider]}){x.detail ? `: ${x.detail}` : ''}</li>)}</ul> : <p className="text-sm text-slate-500">לא הוזנו.</p>}
      </Card>
      <Card className="space-y-1 p-5 text-sm">
        <h2 className="mb-1 font-semibold text-slate-900">סיכום התכנית{finished ? ` (${fmtDate(p.endedAt)})` : ''}</h2>
        {finished ? (
          <>
            <p>סיבת הסיום: {meta.planEndReasons[p.endReason ?? ''] ?? p.endReason} · הצלחת התכנית: {p.successRating} מתוך 5</p>
            {p.difficulties && <p>קשיים: {p.difficulties}</p>}
            {p.whatHelped && <p>מה תרם: {p.whatHelped}</p>}
            {p.followUpNeeded && <p>נדרש המשך: {p.followUpNeeded}</p>}
          </>
        ) : <p className="text-slate-500">הסיכום יופיע כשהתכנית תסתיים.</p>}
      </Card>
    </div>
  );
}

export default function PlanCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const meta = useCareMeta();
  const readOnly = useEditState().readOnly;
  const q = useQuery({ queryKey: ['plan', id], queryFn: () => api.get<PlanFull>(`/plans/${id}`) });
  const [tab, setTab] = useState('plan');
  const [editing, setEditing] = useState(false);
  const [entryKind, setEntryKind] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'start' | 'discard' | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [fin, setFin] = useState({ endDate: todayStr(), reason: 'TERM_ENDED', successRating: '', difficulties: '', whatHelped: '', followUpNeeded: '' });
  const [finErrors, setFinErrors] = useState<Record<string, string>>({});

  const start = useAction(() => api.post(`/plans/${id}/start`), { success: 'התכנית הותנעה', onSuccess: () => setConfirm(null), onError: () => setConfirm(null) });
  const discard = useAction(() => api.post(`/plans/${id}/discard`), { success: 'התכנית הועברה לסל המחזור', onSuccess: () => setConfirm(null) });
  const restore = useAction(() => api.post(`/plans/${id}/restore`), { success: 'התכנית שוחזרה' });
  const finish = useAction(() => api.post(`/plans/${id}/finish`, fin), { success: 'התכנית הסתיימה', silentCodes: ['VALIDATION'], onSuccess: () => setFinishing(false), onError: (e: ApiError) => setFinErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }) });

  if (q.isLoading || meta.isLoading) return <Spinner />;
  if (q.error || !q.data || !meta.data) return <ErrorBlock error={q.error ?? meta.error ?? new Error('התכנית לא נמצאה')} onRetry={() => q.refetch()} />;
  const p = q.data;
  const m = meta.data;
  const open = p.status === 'DRAFT' || p.status === 'ACTIVE';
  const byKind = (kinds: string[]) => p.entries.filter((e) => kinds.includes(e.kind));
  const add = (kind: string) => <Button key={kind} size="sm" disabled={readOnly || !open} onClick={() => setEntryKind(kind)}><Plus className="size-4" aria-hidden /> {m.entryKinds[kind]}</Button>;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'תכניות אישיות', to: '/plans' }, { label: `תכנית #${p.id}` }]}
        title={<>תכנית אישית: <>{p.memberName} <MemberCardLink id={p.memberId} /></></>}
        actions={
          <>
            {p.status === 'DRAFT' && <Button variant="primary" disabled={readOnly} onClick={() => setConfirm('start')}><Rocket className="size-4" aria-hidden /> התנעת התכנית</Button>}
            {p.status === 'DRAFT' && <Button disabled={readOnly} onClick={() => setConfirm('discard')}>העבר לסל המחזור</Button>}
            {p.status === 'DISCARDED' && <Button disabled={readOnly} loading={restore.isPending} onClick={() => restore.mutate(undefined)}>שחזור מסל המחזור</Button>}
            {p.status === 'ACTIVE' && <Button variant="danger" disabled={readOnly} onClick={() => { setFinErrors({}); setFinishing(true); }}>סיים תכנית</Button>}
            <Button onClick={() => nav('/plans')}><ArrowRight className="size-4" aria-hidden /> חזרה לרשימה</Button>
          </>
        }
      />
      <ReadOnlyBanner />
      {!p.subsidized && <div className="mb-4"><InlineAlert tone="red"><span className="block font-semibold">התכנית אינה משויכת לביטוח לאומי ואינה מסובסדת (נפתחה באישור יהודה).</span>{p.eligibility.reasons.length > 0 && <span className="block">{p.eligibility.reasons.join(' · ')}</span>}</InlineAlert></div>}
      <Card className="mb-4 p-4">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 [&>div+div]:lg:border-s [&>div+div]:lg:ps-4">
          {([
            ['סטטוס', <Badge key="s" tone={planTone(p.status)}>{m.planStatus[p.status]}</Badge>],
            ['עו״סית', p.socialWorker],
            ['פתיחת התכנית', fmtDate(p.createdAt)],
            ['התנעה', p.startedAt ? fmtDate(p.startedAt) : '—'],
            ['ביטוח לאומי', p.subsidized ? (p.status === 'ACTIVE' ? <Badge key="b" tone="teal">משויך</Badge> : 'מסובסדת') : 'לא משויכת'],
          ] as [string, React.ReactNode][]).map(([label, value]) => <div key={label}><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-0.5 text-sm text-slate-900">{value}</dd></div>)}
        </dl>
      </Card>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'plan', label: 'בניית התכנית ומימושה' }, { value: 'background', label: 'רקע וסיכום' }, { value: 'care', label: 'ליווי התכנית' }, { value: 'referrals', label: `הפניות (${p.referrals.filter((r) => r.open).length} במעקב)` }]} />
        <TabsContent value="plan">
          {editing ? <BuildForm p={p} meta={m} onDone={() => setEditing(false)} /> : (
            <div className="space-y-3">
              {p.status === 'DRAFT' && <Button disabled={readOnly} onClick={() => setEditing(true)}>עריכת בניית התכנית</Button>}
              <PlanAndRealization p={p} meta={m} />
            </div>
          )}
        </TabsContent>
        <TabsContent value="background"><BackgroundTab p={p} meta={m} /></TabsContent>
        <TabsContent value="care">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">{['MEETING', 'CALL', 'CORRESPONDENCE', 'EXTERNAL', 'CANCELLED', 'ACTIVITY'].map(add)}</div>
            <Card className="overflow-x-auto"><h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">ציר הזמן</h2><TimelineTable meta={m} entries={byKind(['MEETING', 'CALL', 'CORRESPONDENCE', 'EXTERNAL'])} /></Card>
            <Card><h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">פגישות שבוטלו</h2><EntriesTable meta={m} title="פגישות שבוטלו" entries={byKind(['CANCELLED'])} /></Card>
          </div>
        </TabsContent>
        <TabsContent value="referrals"><ReferralsCard meta={m} referrals={p.referrals} /></TabsContent>
      </Tabs>

      <EntryDialog meta={m} kind={entryKind} url={`/plans/${p.id}/entries`} isPlan planStatus={p.status} openReferrals={p.referrals.filter((r) => r.open)} onClose={() => setEntryKind(null)} />
      <ConfirmDialog open={confirm === 'start'} onOpenChange={(o) => !o && setConfirm(null)} title="התנעת התכנית" confirmLabel="התנע" loading={start.isPending} onConfirm={() => start.mutate(undefined)}
        description={p.subsidized ? `מרגע ההתנעה ${p.memberName} משויך לביטוח לאומי. מכסה: ${m.quota.used} מתוך ${m.quota.limit}.` : 'התכנית תותנע ללא שיוך לביטוח לאומי.'} />
      <ConfirmDialog open={confirm === 'discard'} onOpenChange={(o) => !o && setConfirm(null)} title="העברה לסל המחזור" confirmLabel="העבר" loading={discard.isPending} onConfirm={() => discard.mutate(undefined)} description="לטיוטה שלא יצאה לפועל. אפשר לשחזר אותה." />
      <Dialog open={finishing} onOpenChange={(o) => !o && !finish.isPending && setFinishing(false)} title="סיכום וסיום תכנית" wide
        footer={<><Button variant="primary" loading={finish.isPending} onClick={() => finish.mutate(undefined)}>סיים תכנית</Button><Button onClick={() => setFinishing(false)} disabled={finish.isPending}>ביטול</Button></>}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="תאריך סיום"><Input type="date" value={fin.endDate} onChange={(e) => setFin({ ...fin, endDate: e.target.value })} /></Field>
            <Field label="הסיבה לסיום" required error={finErrors.reason}><Select value={fin.reason} onChange={(e) => setFin({ ...fin, reason: e.target.value })}>{Object.entries(m.planEndReasons).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          </div>
          <Field label="העריכי את הצלחת התכנית, מ-1 עד 5" required error={finErrors.successRating}><Select className="max-w-32" value={fin.successRating} onChange={(e) => setFin({ ...fin, successRating: e.target.value })}><option value="">בחירה</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
          <Field label="מה היו הקשיים במימוש התכנית"><Textarea className="min-h-16" value={fin.difficulties} onChange={(e) => setFin({ ...fin, difficulties: e.target.value })} /></Field>
          <Field label="מה תרם למימוש התכנית"><Textarea className="min-h-16" value={fin.whatHelped} onChange={(e) => setFin({ ...fin, whatHelped: e.target.value })} /></Field>
          <Field label="האם נדרש המשך, ואם כן איזה"><Textarea className="min-h-16" value={fin.followUpNeeded} onChange={(e) => setFin({ ...fin, followUpNeeded: e.target.value })} /></Field>
          <p className="text-xs text-slate-500">משוב המטופל בסיום התכנית יתווסף כשיוגדרו השדות.</p>
          {finErrors._ && <InlineAlert tone="red">{finErrors._}</InlineAlert>}
        </div>
      </Dialog>
    </>
  );
}
