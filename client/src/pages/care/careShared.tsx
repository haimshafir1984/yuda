import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, Field, InlineAlert, Input, Select, Textarea, Tone } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';

/** טיפוסים ורכיבים משותפים לתכנית אישית ולייעוץ קצר. התוויות מגיעות מהשרת (care-meta) */

export type Labels = Record<string, string>;
export interface CareMeta {
  needGroups: { title: string; items: Labels }[];
  externalTypes: Labels;
  externalProviders: Labels;
  responseGroups: { title: string; items: Labels }[];
  alwaysResponse: string;
  supportTopics: Labels;
  rightsTopics: Labels;
  interventions: Labels;
  interventionGroups: { title: string; items: string[] }[];
  infoTopics: Labels;
  talkTopics: Labels;
  swSections: Labels;
  legacyNeeds: Labels;
  claimTypes: Labels;
  formats: Labels;
  durations: Labels;
  entryKinds: Labels;
  activityTypes: Labels;
  activityDetailTypes: string[];
  referralStatus: Labels;
  closedReferrals: string[];
  planStatus: Labels;
  planEndReasons: Labels;
  natures: Labels;
  quota: { year: number; limit: number; used: number };
}
export interface EntryDetails { info: string[]; infoOther: string | null; claimOther: string | null; talk: string[] }
export interface CareEntry {
  id: number; kind: string; date: string; topics: string[]; interventions: string[]; claimTypes: string[]; needCodes: string[]; details: EntryDetails; partnerName: string | null; format: string | null; duration: string | null;
  summary: string | null; contactName: string | null; contactRole: string | null; responseCode: string | null; author: string | null;
}
export interface CareReferral { id: number; orgName: string; referredAt: string; status: string; statusUpdatedAt: string; open: boolean }
export interface PlanRow {
  id: number; memberId: number; memberName: string; socialWorker: string; requestId: number | null; status: string; subsidized: boolean; exceptionApproved: boolean;
  startedAt: string | null; plannedEndDate: string | null; endedAt: string | null; createdAt: string; meetings?: number; openReferrals?: number;
}
export interface PlanFull extends PlanRow {
  eligibility: { eligible: boolean; reasons: string[] };
  background: string | null;
  needs: { code: string; detail: string }[];
  externalCurrent: { type: string; provider: string; detail: string }[];
  responses: { code: string; detail: string }[];
  endReason: string | null; successRating: number | null; difficulties: string | null; whatHelped: string | null; followUpNeeded: string | null;
  entries: CareEntry[];
  referrals: CareReferral[];
  realization: {
    byResponse: Record<string, { date: string; text: string }[]>;
    swSections: Record<string, { date: string; text: string }[]>;
    meetings: number;
    successfulReferrals: CareReferral[];
    timeline: { elapsedDays: number; totalDays: number; percent: number } | null;
    activities: { date: string; type: string; text: string }[];
  };
  memberAge: number | null;
  memberMaritalStatus: string | null;
}
export interface ConsultationRow {
  id: number; memberId: number; memberName: string; socialWorker: string; requestId: number | null; natures: string[]; status: 'ACTIVE' | 'FINISHED';
  startDate: string; endDate: string | null; endNotes: string | null; meetings: number; entries: CareEntry[]; referrals: CareReferral[];
}
export interface MemberCare {
  plans: PlanRow[];
  consultations: ConsultationRow[];
  eligibility: { eligible: boolean; reasons: string[] };
  consultationBlocked: string | null;
}

export const useCareMeta = () => useQuery({ queryKey: ['care-meta'], queryFn: () => api.get<CareMeta>('/care-meta') });
export const planTone = (s: string): Tone => (({ DRAFT: 'amber', ACTIVE: 'green', FINISHED: 'gray', DISCARDED: 'gray' }) as Record<string, Tone>)[s] ?? 'gray';

export const responseText = (meta: CareMeta, code: string) => {
  if (code.startsWith('REF:')) return `הפניה למענה חיצוני: ${meta.externalTypes[code.slice(4)] ?? code.slice(4)}`;
  for (const g of meta.responseGroups) if (g.items[code]) return g.items[code];
  return code;
};
export const needText = (meta: CareMeta, code: string) => meta.needGroups.map((g) => g.items[code]).find(Boolean) ?? meta.legacyNeeds[code] ?? code;
const list = (codes: string[], labels: Labels) => codes.map((c) => labels[c] ?? c).join(', ');

export function CheckList({ legend, options, value, onChange, error, hideLegend, small }: { legend: string; options: Labels; value: string[]; onChange: (v: string[]) => void; error?: string; hideLegend?: boolean; small?: boolean }) {
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : small ? 'mb-2 text-xs font-medium text-slate-500' : 'mb-2 text-sm font-semibold text-slate-900'}>{legend}</legend>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {Object.entries(options).map(([k, l]) => <Checkbox key={k} label={l} checked={value.includes(k)} onChange={(c) => onChange(c ? [...value, k] : value.filter((x) => x !== k))} />)}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </fieldset>
  );
}

const blank = (kind: string) => ({
  kind, date: todayStr(), topics: [] as string[], interventions: [] as string[], claimTypes: [] as string[], needCodes: [] as string[], details: { info: [] as string[], infoOther: '', claimOther: '', talk: [] as string[] }, partnerName: '', format: 'FRONTAL', duration: 'HOUR',
  summary: '', contactName: '', contactRole: '', responseCode: '', referralUpdates: {} as Record<number, string>,
});

/** הוספת תיעוד: פגישה, שיחה, התכתבות, אינטראקציה עם גורם חיצוני, ביטול, או פעילות לא מתועדת */
export function EntryDialog({ meta, kind, url, isPlan, planStatus, openReferrals, onClose }: {
  meta: CareMeta; kind: string | null; url: string; isPlan: boolean; planStatus?: string; openReferrals: CareReferral[]; onClose: () => void;
}) {
  const [f, setF] = useState(blank(''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (kind && f.kind !== kind) { setF(blank(kind)); setErrors({}); }
  const close = () => { setF(blank('')); setErrors({}); onClose(); };
  const save = useAction(
    () => api.post(url, { ...f, referralUpdates: Object.entries(f.referralUpdates).map(([id, status]) => ({ id: Number(id), status })) }),
    { success: 'התיעוד נשמר', silentCodes: ['VALIDATION'], onSuccess: close, onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }) },
  );
  const planMeeting = isPlan && f.kind === 'MEETING';
  const activityNeedsDetail = f.kind === 'ACTIVITY' && meta.activityDetailTypes.includes(f.responseCode.replace('ACT:', ''));
  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => ({ ...p, [k]: '' })); };
  const setDetail = <K extends keyof EntryDetails>(k: K, v: ReturnType<typeof blank>['details'][K]) => { setF((p) => ({ ...p, details: { ...p.details, [k]: v } })); setErrors((p) => ({ ...p, [k]: '' })); };
  const tick = (code: string, checked: boolean) => set('interventions', checked ? [...f.interventions, code] : f.interventions.filter((x) => x !== code));
  const summaryLabel = planMeeting ? 'סיכום פגישה' : f.kind === 'CANCELLED' ? 'תיאור הביטול' : 'פרטים';

  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && !save.isPending && close()} title={kind ? meta.entryKinds[kind] : ''} wide
      footer={<><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>{f.kind !== 'MEETING' && <Button onClick={close} disabled={save.isPending}>ביטול</Button>}</>}>
      {kind && (
        <div className="space-y-4">
          <Field label={f.kind === 'CANCELLED' ? 'תאריך הפגישה שהייתה אמורה להיות' : 'תאריך'} required error={errors.date}><Input type="date" className="max-w-56" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
          {f.kind === 'EXTERNAL' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="שם הגורם" required error={errors.contactName}><Input value={f.contactName} onChange={(e) => set('contactName', e.target.value)} /></Field>
              <Field label="תפקיד"><Input value={f.contactRole} onChange={(e) => set('contactRole', e.target.value)} /></Field>
            </div>
          )}
          {f.kind === 'ACTIVITY' && (
            <>
              <Field label="סוג הפעילות" required error={errors.responseCode}>
                <Select value={f.responseCode} onChange={(e) => set('responseCode', e.target.value)}><option value="">בחירה</option>{Object.entries(meta.activityTypes).map(([k, l]) => <option key={k} value={`ACT:${k}`}>{l}</option>)}</Select>
              </Field>
              {activityNeedsDetail && <Field label="פירוט" required error={errors.summary} hint="כמה מילים"><Input maxLength={120} value={f.summary} onChange={(e) => set('summary', e.target.value)} /></Field>}
              {f.responseCode === 'ACT:THURSDAY' && <p className="text-xs text-slate-500">חמישי בחצר מתקיים ביום חמישי, והמערכת תבקש לתקן תאריך שאינו יום חמישי.</p>}
            </>
          )}
          {planMeeting && (
            <>
              {planStatus !== 'DRAFT' && (
                <section className="space-y-5 rounded-lg border border-slate-200 p-4">
                  <h3 className="text-base font-bold text-slate-900">התערבויות בפגישה</h3>
                  {meta.interventionGroups.map((g) => (
                    <div key={g.title || 'last'} className="space-y-3">
                      {g.title && <h4 className="text-sm font-semibold text-slate-800">{g.title}</h4>}
                      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                        {g.items.map((code) => <Checkbox key={code} label={meta.interventions[code]} checked={f.interventions.includes(code)} onChange={(c) => tick(code, c)} />)}
                      </div>
                      {g.items.includes('INFO_ACCESS') && f.interventions.includes('INFO_ACCESS') && (
                        <div className="space-y-2 rounded-md bg-slate-50 p-3">
                          <CheckList small legend="איזה זכויות ושירותים?" options={meta.infoTopics} value={f.details.info} onChange={(v) => setDetail('info', v)} error={errors.info} />
                          {f.details.info.includes('OTHER_TOPIC') && <Field label="אחר" required error={errors.infoOther}><Input value={f.details.infoOther} onChange={(e) => setDetail('infoOther', e.target.value)} /></Field>}
                        </div>
                      )}
                      {g.items.includes('CLAIM') && f.interventions.includes('CLAIM') && (
                        <div className="space-y-2 rounded-md bg-slate-50 p-3">
                          <CheckList small legend="סוג התביעה" options={meta.claimTypes} value={f.claimTypes} onChange={(v) => set('claimTypes', v)} error={errors.claimTypes} />
                          {f.claimTypes.includes('OTHER_CLAIM') && <Field label="אחר" required error={errors.claimOther}><Input value={f.details.claimOther} onChange={(e) => setDetail('claimOther', e.target.value)} /></Field>}
                        </div>
                      )}
                      {g.items.includes('THERAPEUTIC_TALK') && f.interventions.includes('THERAPEUTIC_TALK') && (
                        <div className="rounded-md bg-slate-50 p-3"><CheckList small legend="על מה היה השיח?" options={meta.talkTopics} value={f.details.talk} onChange={(v) => setDetail('talk', v)} error={errors.talk} /></div>
                      )}
                    </div>
                  ))}
                  {f.interventions.includes('EXTERNAL_PARTNER') && (
                    <div className="space-y-4">
                      <Field label="סוג המענה" required error={errors.responseCode} hint="הרשימה זהה לבניית התכנית. הקישור מתועד מול המענה הזה במימוש">
                        <Select value={f.responseCode} onChange={(e) => set('responseCode', e.target.value)}><option value="">בחירה</option>{Object.entries(meta.externalTypes).map(([k, l]) => <option key={k} value={`REF:${k}`}>{l}</option>)}</Select>
                      </Field>
                      <Field label="שם הגורם החיצוני (למשל מרכז הזדמנות)" required error={errors.partnerName} hint="תיווצר הפניה למעקב"><Input value={f.partnerName} onChange={(e) => set('partnerName', e.target.value)} /></Field>
                    </div>
                  )}
                </section>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="פורמט הפגישה"><Select value={f.format} onChange={(e) => set('format', e.target.value)}>{Object.entries(meta.formats).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="משך הפגישה"><Select value={f.duration} onChange={(e) => set('duration', e.target.value)}>{Object.entries(meta.durations).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              </div>
            </>
          )}
          {f.kind === 'MEETING' && openReferrals.length > 0 && (
            <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-medium text-slate-800">מה הסטטוס של ההפניות הפתוחות?</p>
              {openReferrals.map((r) => (
                <Field key={r.id} label={`${r.orgName} (הופנה ${fmtDate(r.referredAt)})`}>
                  <Select value={f.referralUpdates[r.id] ?? r.status} onChange={(e) => set('referralUpdates', { ...f.referralUpdates, [r.id]: e.target.value })}>{Object.entries(meta.referralStatus).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                </Field>
              ))}
            </div>
          )}
          {f.kind !== 'ACTIVITY' && <Field label={summaryLabel} required error={errors.summary}><Textarea className="min-h-24" value={f.summary} onChange={(e) => set('summary', e.target.value)} /></Field>}
          {f.kind === 'CALL' && <p className="text-xs text-slate-500">מתעדים רק שיחות חשובות.</p>}
          {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
        </div>
      )}
    </Dialog>
  );
}

export function EntriesTable({ meta, entries, title, compact }: { meta: CareMeta; entries: CareEntry[]; title: string; compact?: boolean }) {
  const cols: Column<CareEntry>[] = [
    { key: 'd', header: 'תאריך', cell: (e) => fmtDate(e.date) },
    { key: 'k', header: 'סוג', cell: (e) => <Badge tone={e.kind === 'CANCELLED' ? 'amber' : 'gray'}>{meta.entryKinds[e.kind]}</Badge> },
    {
      key: 'i', header: 'נושאים והתערבויות',
      cell: (e) => (
        <span className="block max-w-sm text-xs text-slate-700">
          {e.topics.length > 0 && <span className="block">{list(e.topics, { ...meta.supportTopics, ...meta.rightsTopics })}</span>}
          {e.interventions.length > 0 && <span className="block">{list(e.interventions, meta.interventions)}{e.claimTypes.length ? ` (${list(e.claimTypes, meta.claimTypes)})` : ''}{e.partnerName ? `: ${e.partnerName}` : ''}</span>}
          {e.contactName && <span className="block">{e.contactName}{e.contactRole ? `, ${e.contactRole}` : ''}</span>}
          {e.responseCode && <span className="block">{responseText(meta, e.responseCode)}</span>}
          {e.format && <span className="block text-slate-500">{meta.formats[e.format]}, {meta.durations[e.duration ?? 'HOUR']}</span>}
        </span>
      ),
    },
    { key: 's', header: 'פרטים', cell: (e) => <span className="block max-w-md whitespace-pre-line">{e.summary ?? '—'}</span> },
    { key: 'a', header: 'תיעד', cell: (e) => e.author ?? '—' },
  ];
  return <DataTable caption={title} columns={compact ? (entries.some((e) => e.contactName) ? cols.map((c) => (c.key === 'i' ? { key: 'i', header: 'הגורם', cell: (e: CareEntry) => (e.contactName ? `${e.contactName}${e.contactRole ? `, ${e.contactRole}` : ''}` : '—') } : c)) : cols.filter((c) => c.key !== 'i')) : cols} rows={entries} rowKey={(e) => e.id} empty={<EmptyState title="אין תיעוד" />} />;
}

export function ReferralsCard({ meta, referrals, action }: { meta: CareMeta; referrals: CareReferral[]; action?: React.ReactNode }) {
  const { readOnly } = useEditState();
  const update = useAction((v: { id: number; status: string }) => api.put(`/care-referrals/${v.id}`, { status: v.status }), { success: 'סטטוס ההפניה עודכן' });
  const cols: Column<CareReferral>[] = [
    { key: 'o', header: 'הגורם', cell: (r) => <span className="font-medium">{r.orgName}</span> },
    { key: 'd', header: 'תאריך ההפניה', cell: (r) => fmtDate(r.referredAt) },
    { key: 'f', header: 'מצב', cell: (r) => (r.status === 'WAITLIST' || r.status === 'PAUSED' ? <Badge tone="gray">מושהה</Badge> : <Badge tone={r.open ? 'amber' : r.status === 'STARTED' ? 'green' : 'gray'}>{r.open ? 'במעקב' : 'סגורה'}</Badge>) },
    { key: 's', header: 'סטטוס', cell: (r) => <Select aria-label={`סטטוס ההפניה אל ${r.orgName}`} disabled={readOnly} value={r.status} onChange={(e) => update.mutate({ id: r.id, status: e.target.value })}>{Object.entries(meta.referralStatus).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select> },
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3"><h2 className="font-semibold text-slate-900">הפניות לגורמים חיצוניים</h2>{action}</div>
      <DataTable caption="הפניות לגורמים חיצוניים" columns={cols} rows={referrals} rowKey={(r) => r.id} empty={<EmptyState title="אין הפניות" text="הפניה נוצרת כשמסמנים בפגישה קישור לגורם שת״פ חיצוני." />} />
    </Card>
  );
}

/** ציר הזמן של תכנית אישית: בשורה תאריך, סוג ופרטים קצרים, ובלחיצה על החץ נפתחים כל הפרטים */
export function TimelineTable({ meta, entries }: { meta: CareMeta; entries: CareEntry[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const short = (e: CareEntry) => (e.kind === 'MEETING' ? [e.format && meta.formats[e.format], e.duration && meta.durations[e.duration]].filter(Boolean).join(', ') : e.contactName ? `${e.contactName}${e.contactRole ? `, ${e.contactRole}` : ''}` : '');
  const row = (label: string, value: React.ReactNode) => <div key={label}><dt className="text-xs font-semibold text-slate-600">{label}</dt><dd className="mt-0.5 text-sm text-slate-900">{value}</dd></div>;
  if (!entries.length) return <EmptyState title="אין עדיין תיעוד" />;
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">ציר הזמן</caption>
      <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600"><th className="p-3 text-start">תאריך</th><th className="p-3 text-start">סוג</th><th className="p-3 text-start">פרטים</th><th className="w-12 p-3"><span className="sr-only">פתיחת פרטים</span></th></tr></thead>
      <tbody>
        {entries.map((e) => (
          <Fragment key={e.id}>
            <tr className="border-b border-slate-100">
              <td className="p-3">{fmtDate(e.date)}</td>
              <td className="p-3"><Badge tone="gray">{meta.entryKinds[e.kind]}</Badge></td>
              <td className="p-3 text-slate-700">{short(e) || '—'}</td>
              <td className="p-3"><button type="button" className="rounded p-1 text-slate-600 hover:bg-slate-100" aria-expanded={open === e.id} aria-label={open === e.id ? 'סגירת הפרטים' : 'הצגת כל הפרטים'} onClick={() => setOpen(open === e.id ? null : e.id)}><ChevronDown className={`size-4 transition-transform ${open === e.id ? 'rotate-180' : ''}`} aria-hidden /></button></td>
            </tr>
            {open === e.id && (
              <tr className="border-b border-slate-100 bg-slate-50">
                <td colSpan={4} className="p-4">
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {e.topics.length > 0 && row('נושאים שעלו בפגישה', list(e.topics, { ...meta.supportTopics, ...meta.rightsTopics }))}
                    {e.interventions.length > 0 && row('התערבויות בפגישה', list(e.interventions, meta.interventions))}
                    {e.details.info.length > 0 && row('זכויות ושירותים שהונגשו', list(e.details.info, meta.infoTopics) + (e.details.infoOther ? ` (${e.details.infoOther})` : ''))}
                    {e.claimTypes.length > 0 && row('סוג התביעה', list(e.claimTypes, meta.claimTypes) + (e.details.claimOther ? ` (${e.details.claimOther})` : ''))}
                    {e.details.talk.length > 0 && row('נושאי השיח הטיפולי', list(e.details.talk, meta.talkTopics))}
                    {e.partnerName && row('שם הגורם החיצוני', e.partnerName)}
                    {e.responseCode?.startsWith('REF:') && row('סוג המענה', responseText(meta, e.responseCode))}
                    {e.contactName && row('הגורם', `${e.contactName}${e.contactRole ? `, ${e.contactRole}` : ''}`)}
                    {e.needCodes.length > 0 && row('צרכים מהתכנית שעלו', e.needCodes.map((c) => needText(meta, c)).join(', '))}
                    {e.format && row('פורמט ומשך', `${meta.formats[e.format]}, ${meta.durations[e.duration ?? 'HOUR']}`)}
                    {row(e.kind === 'MEETING' ? 'סיכום פגישה' : 'פרטים', <span className="whitespace-pre-line">{e.summary ?? '—'}</span>)}
                    {row('תיעד', e.author ?? '—')}
                  </dl>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
