import WorkshopFinanceTab from '../finance/WorkshopFinanceTab';
import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { LEVEL, useCan, useEditState } from '../../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, MessageSquare, Send } from 'lucide-react';
import SendMessageDialog from '../../components/SendMessageDialog';
import ActivityTypeFields from '../../components/ActivityTypeFields';
import FamilyPanel from '../family/FamilyPanel';
import { RemindersTab, WaitlistTab } from './WorkshopExtraTabs';
import WorkshopContentTab from './WorkshopContentTab';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Dialog, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDate, fmtDateRange, fmtMoney, genderLabel, kindLabel, priceTypeLabel, registrationModeLabel, statusLabel, activityText } from '../../lib/format';
import { siteEventUrl } from '../../lib/siteLinks';
import type { RegistrantRow, Workshop } from '../../lib/types';
import { statusTone } from './WorkshopsList';
import { AttendanceTab, QuestionsTab, RegistrantsTab, SessionDates } from './WorkshopTabs';

const save = (id: number, patch: Record<string, unknown>) => api.put<Workshop>(`/workshops/${id}`, patch);

const LIVE_STATUSES = ['PUBLISHED', 'ONGOING'];

/** פתיחה וסגירה של הרישום, בשמירה מיידית. פותחים מחדש רק פעילות שעוד לא התקיימה */
function RegistrationToggle({ w }: { w: Workshop }) {
  const what = w.kind === 'EVENT' ? 'לאירוע' : 'לסדנה';
  const mut = useAction((open: boolean) => save(w.id, { registrationOpen: open }), { success: 'הרישום עודכן' });
  const last = w.endDate ?? w.startDate;
  const over = !!last && last.slice(0, 10) < new Date().toLocaleDateString('en-CA');
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
      <span className="font-medium text-slate-800">{`הרישום ${what} ${w.registrationOpen ? 'פתוח' : 'סגור'} כעת.`}</span>
      {w.registrationOpen ? <Button size="sm" loading={mut.isPending} onClick={() => mut.mutate(false)}>סגור רישום</Button>
        : !over && <Button size="sm" loading={mut.isPending} onClick={() => mut.mutate(true)}>פתח רישום</Button>}
    </div>
  );
}

function GeneralTab({ w }: { w: Workshop }) {
  const canPublish = useCan('workshops', LEVEL.MANAGE);
  const canVendors = useCan('vendors', LEVEL.VIEW);
  // להעביר פעילות שאינה באוויר למצב חי זה פרסום, ודורש ניהול (השרת אוכף)
  const statusBlocked = (s: string) => (w.isInternal && s === 'PUBLISHED' && w.status !== 'PUBLISHED') || (!w.isInternal && !canPublish && ((LIVE_STATUSES.includes(s) && !LIVE_STATUSES.includes(w.status)) || (s === 'DRAFT' && LIVE_STATUSES.includes(w.status))));
  const awaitingDates = w.format === 'MULTI' && w.sessionCount === 0 && !!w.plannedSessionCount;
  const takesDate = w.format === 'SINGLE' || awaitingDates;
  const coordinators = useQuery({ queryKey: ['workshop-coordinators'], queryFn: () => api.get<{ id: number; name: string }[]>('/workshop-coordinators') });
  const init = () => ({
    name: w.name, facilitator: w.facilitator ?? '',
    coordinatorId: w.coordinatorId == null ? '' : String(w.coordinatorId), attendanceRequired: w.attendanceRequired,
    startDate: w.format === 'SINGLE' ? w.startDate ?? '' : '', startTime: w.startTime ?? '', endTime: w.endTime ?? '',
    isPaid: w.isPaid, price: w.price == null ? '' : String(w.price), priceType: w.priceType as string, nationalInsurance: w.nationalInsurance,
    status: w.status, isInternal: w.isInternal,
    activityType: w.activityType, fixedType: w.fixedType ?? '', seriesName: w.seriesName ?? '', socialType: w.socialType ?? 'GENERAL', isSocial: w.isSocial, isHoliday: w.isHoliday, isAnniversary: w.isAnniversary,
  });
  const [v, setV] = useState(init);
  const [fam, setFam] = useState({ type: w.familyType ?? '', linkedId: w.linkedWorkshopId ? String(w.linkedWorkshopId) : '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { setV(init()); setFam({ type: w.familyType ?? '', linkedId: w.linkedWorkshopId ? String(w.linkedWorkshopId) : '' }); }, [JSON.stringify(w)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    setErrors((p) => ({ ...p, [k]: '' }));
  };
  const mut = useAction(async ({ __family, ...p }: Record<string, unknown>) => {
    if (__family) await api.put(`/workshops/${w.id}/family`, __family);
    return save(w.id, p);
  }, {
    success: 'הפרטים נשמרו',
    silentCodes: ['VALIDATION'],
    onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields),
  });

  const submit = () => {
    const e: Record<string, string> = {};
    if (!v.name.trim()) e.name = 'שם הוא שדה חובה';
    if (v.isPaid && !(Number(v.price) > 0)) e.price = 'יש להזין מחיר לסדנה בתשלום';
    if (v.startTime && v.endTime && v.endTime <= v.startTime) e.endTime = 'שעת הסיום חייבת להיות אחרי שעת ההתחלה';
    if (fam.type === 'SUMMARY' && !fam.linkedId) e.linkedWorkshopId = 'יש לבחור את ערב ההורים שאותו מסכמים';
    setErrors(e);
    if (Object.keys(e).length) return;
    const { startDate, coordinatorId, ...rest } = v;
    const famChanged = fam.type !== (w.familyType ?? '') || (fam.type === 'SUMMARY' && fam.linkedId !== String(w.linkedWorkshopId ?? ''));
    mut.mutate({ __family: famChanged ? { familyType: fam.type || null, linkedWorkshopId: fam.type === 'SUMMARY' ? Number(fam.linkedId) : null } : null, ...rest, socialType: rest.isSocial ? rest.socialType : null, coordinatorId: coordinatorId === '' ? null : Number(coordinatorId), price: v.isPaid ? Number(v.price) : null, ...(takesDate && startDate ? { startDate } : {}) });
  };

  return (
    <Card className="p-5">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!mut.isPending) submit(); }} className="space-y-5">
        <ActivityTypeFields kind={w.kind} v={v} errors={errors} onChange={(patch) => setV((p) => ({ ...p, ...patch }))} family={w.kind === 'EVENT' ? fam : undefined} onFamily={setFam} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="סוג"><Input value={`${kindLabel[w.kind]} ${w.format === 'SINGLE' ? '(חד-פעמי)' : '(מרובה מפגשים)'}`} disabled readOnly /></Field>
          <Field label="שם" required error={errors.name} className="lg:col-span-2"><Input value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label={w.kind === 'EVENT' ? 'אמן (לא חובה)' : 'מנחה (השם שמוצג)'} hint='קישור לכרטיס ספק, מחיר ושיטת תשלום: בלשונית "כספים"'><Input value={v.facilitator} onChange={(e) => set('facilitator', e.target.value)} /></Field>
          {takesDate ? (
            <Field label={awaitingDates ? 'תאריך המפגש הראשון' : 'תאריך'} hint={awaitingDates ? `בשמירה ייווצרו ${w.plannedSessionCount} מפגשים בהפרש שבועי` : undefined}><Input type="date" value={v.startDate} onChange={(e) => set('startDate', e.target.value)} /></Field>
          ) : (
            <Field label="תאריכי הסדנה" hint={`${w.sessionCount} מפגשים. המועדים משתנים ברשימה שמתחת`}><Input disabled readOnly value={fmtDateRange(w.startDate, w.endDate)} /></Field>
          )}
          <div className="hidden lg:block" />
          <Field label="שעת התחלה (ברירת מחדל, לא חובה)" hint="אפשר להשאיר ריק ולהשלים מאוחר יותר"><Input type="time" value={v.startTime} onChange={(e) => set('startTime', e.target.value)} /></Field>
          <Field label="שעת סיום (ברירת מחדל, לא חובה)" error={errors.endTime}><Input type="time" value={v.endTime} onChange={(e) => set('endTime', e.target.value)} /></Field>
          <div className="hidden lg:block" />
          <Field label="תשלום">
            <Select value={v.isPaid ? 'PAID' : 'FREE'} onChange={(e) => set('isPaid', e.target.value === 'PAID')}>
              <option value="FREE">בחינם</option>
              <option value="PAID">בתשלום</option>
            </Select>
          </Field>
          {v.isPaid && <Field label="מחיר בשקלים" required error={errors.price}><Input ltr type="number" min={0} step="0.01" value={v.price} onChange={(e) => set('price', e.target.value)} /></Field>}
          {v.isPaid && w.format === 'MULTI' && (
            <Field label="סוג המחיר"><Select value={v.priceType} onChange={(e) => set('priceType', e.target.value)}>{Object.entries(priceTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          )}
          <div className="hidden lg:block" />
          <Field label="סטטוס" hint={canPublish || LIVE_STATUSES.includes(w.status) ? undefined : 'פרסום דורש הרשאת ניהול'}>
            <Select value={v.status} onChange={(e) => set('status', e.target.value as Workshop['status'])}>
              {Object.entries(statusLabel).map(([k, l]) => <option key={k} value={k} disabled={statusBlocked(k)}>{l}</option>)}
            </Select>
          </Field>
          <Field label="רכז אחראי" hint="משתמש עם הרשאה לפעילות הזאת בלבד">
            <Select value={v.coordinatorId} onChange={(e) => set('coordinatorId', e.target.value)}><option value="">ללא</option>{(coordinators.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
        </div>
        <Checkbox label="תבוצע בדיקת נוכחות" checked={v.attendanceRequired} onChange={(c) => set('attendanceRequired', c)} />
        {w.registrationApplies && <RegistrationToggle w={w} />}
        {!!w.lecturers?.length && (
          <p className="text-sm text-slate-700">
            מרצים ומנחים מרשימת הספקים: {w.lecturers.map((l, i) => <span key={l.vendorId}>{i > 0 && ', '}{canVendors ? <Link className="text-teal-700 underline" to={`/vendors/${l.vendorId}`}>{l.name}</Link> : l.name}</span>)}
          </p>
        )}
        <Button type="submit" variant="primary" loading={mut.isPending}>שמירת שינויים</Button>
      </form>
    </Card>
  );
}

/** בחירת פעילות בהקלדה: הרשימה ארוכה מדי לרשימה נפתחת */
function WorkshopSearch({ label, hint, options, value, onChange }: { label: string; hint: string; options: Workshop[]; value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState('');
  const picked = options.find((o) => String(o.id) === value);
  const found = q.trim() ? options.filter((o) => o.name.includes(q.trim())).slice(0, 8) : [];
  if (value)
    return (
      <div>
        <p className="mb-1 text-sm font-medium text-slate-700">{label}</p>
        <div className="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="font-medium">{picked?.name ?? '…'}</span>
          <Button size="sm" onClick={() => { onChange(''); setQ(''); }}>הסרת ההגבלה</Button>
        </div>
      </div>
    );
  return (
    <div>
      <Field label={label} hint={hint}><Input type="search" placeholder="ללא הגבלה. להגבלה מקלידים שם סדנה" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      {!!q.trim() && (
        <ul className="mt-1 divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
          {found.map((o) => <li key={o.id}><button type="button" className="block w-full px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => onChange(String(o.id))}>{o.name}</button></li>)}
          {!found.length && <li className="px-3 py-2 text-sm text-slate-500">לא נמצאה פעילות כזאת</li>}
        </ul>
      )}
    </div>
  );
}

function RegistrationSettingsTab({ w }: { w: Workshop }) {
  const all = useQuery({ queryKey: ['workshops', 'all'], queryFn: () => api.get<Workshop[]>('/workshops') });
  const init = () => ({
    registrationMode: w.registrationMode as string, hasAcceptance: w.hasAcceptance, acceptanceMessage: w.acceptanceMessage ?? '', autoCloseRegistration: w.autoCloseRegistration,
    genderRestriction: w.genderRestriction ?? '', minAge: w.minAge == null ? '' : String(w.minAge), maxAge: w.maxAge == null ? '' : String(w.maxAge),
    requireNationalInsurance: w.requireNationalInsurance, excludeId: w.excludeParticipantsOfWorkshopId == null ? '' : String(w.excludeParticipantsOfWorkshopId),
    rejectMessage: w.rejectMessage ?? '', closedMessage: w.closedMessage ?? '', completionMessage: w.completionMessage ?? '',
  });
  const [v, setV] = useState(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setV(init()), [JSON.stringify(w)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => { setV((p) => ({ ...p, [k]: val })); setErrors((p) => ({ ...p, [k]: '' })); };
  const mut = useAction((p: Record<string, unknown>) => save(w.id, p), {
    success: 'הגדרות ההרשמה נשמרו',
    silentCodes: ['VALIDATION'],
    onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields),
  });
  const submit = () => {
    const e: Record<string, string> = {};
    if (v.minAge && v.maxAge && Number(v.minAge) > Number(v.maxAge)) e.maxAge = 'גיל מקסימלי קטן מהגיל המינימלי';
    setErrors(e);
    if (Object.keys(e).length) return;
    const { excludeId, ...rest } = v;
    mut.mutate({ ...rest, minAge: v.minAge === '' ? null : Number(v.minAge), maxAge: v.maxAge === '' ? null : Number(v.maxAge), excludeParticipantsOfWorkshopId: excludeId === '' ? null : Number(excludeId) });
  };
  const isEvent = w.kind === 'EVENT';
  return (
    <Card className="max-w-3xl p-5">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!mut.isPending) submit(); }} className="space-y-5">
        <Field label="תהליך קבלה">
          <Checkbox label="יש תהליך קבלה (הרשמה מהאתר ממתינה לאישור)" checked={v.hasAcceptance} onChange={(c) => set('hasAcceptance', c)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="חובת רישום" hint={isEvent ? undefined : 'בסדנאות תמיד חובה להירשם'}>
            {isEvent ? (
              <Select value={v.registrationMode} onChange={(e) => set('registrationMode', e.target.value)}>
                {Object.entries(registrationModeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            ) : (
              <Input disabled readOnly value={registrationModeLabel.REQUIRED} />
            )}
          </Field>
          <div className="flex flex-col justify-end gap-2 pb-2">
            {w.registrationApplies && <RegistrationToggle w={w} />}
            {w.format === 'MULTI' && <Checkbox label="לסגור את הרישום אוטומטית עם תחילת הסדנה" checked={v.autoCloseRegistration} onChange={(c) => set('autoCloseRegistration', c)} />}
          </div>
        </div>
        <fieldset className="!mt-8 space-y-4 rounded-md border border-slate-300 p-4">
          <legend className="px-2 text-base font-bold text-slate-900">הגבלת משתתפים לפי קריטריון</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="לפי מגדר">
              <Select value={v.genderRestriction} onChange={(e) => set('genderRestriction', e.target.value)}>
                <option value="">ללא הגבלה</option>
                <option value="FEMALE">{genderLabel.FEMALE} בלבד</option>
                <option value="MALE">{genderLabel.MALE} בלבד</option>
              </Select>
            </Field>
            <Field label="גיל מינימלי" error={errors.minAge}><Input ltr type="number" min={0} max={120} value={v.minAge} onChange={(e) => set('minAge', e.target.value)} /></Field>
            <Field label="גיל מקסימלי" error={errors.maxAge}><Input ltr type="number" min={0} max={120} value={v.maxAge} onChange={(e) => set('maxAge', e.target.value)} /></Field>
          </div>
          <Checkbox label="חובה להשתייך לתכנית ביטוח לאומי" checked={v.requireNationalInsurance} onChange={(c) => set('requireNationalInsurance', c)} />
          <WorkshopSearch label="רק מי שלא השתתף בסדנה" hint="מקלידים חלק מהשם ובוחרים. נבדק לפי נוכחות בפועל בסדנה שנבחרה" options={(all.data ?? []).filter((x) => x.id !== w.id)} value={v.excludeId} onChange={(id) => set('excludeId', id)} />
        </fieldset>
        <fieldset className="!mt-8 space-y-4 rounded-md border border-slate-300 p-4">
          <legend className="px-2 text-base font-bold text-slate-900">הודעות לנרשמים באתר (אם לא ימולאו, יוצגו ברירות המחדל)</legend>
          <Field label="הודעת דחייה למי שלא מתאים לקריטריון"><Textarea className="min-h-16" value={v.rejectMessage} onChange={(e) => set('rejectMessage', e.target.value)} /></Field>
          <Field label="הודעה בסיום הרישום (שומרים לך מקום)"><Textarea className="min-h-16" value={v.completionMessage} onChange={(e) => set('completionMessage', e.target.value)} /></Field>
          {v.hasAcceptance && <Field label="הודעה בסיום רישום לסדנה עם תהליך קבלה"><Textarea className="min-h-16" value={v.acceptanceMessage} onChange={(e) => set('acceptanceMessage', e.target.value)} /></Field>}
          <Field label="הודעה אחרי שהרישום נסגר"><Textarea className="min-h-16" value={v.closedMessage} onChange={(e) => set('closedMessage', e.target.value)} /></Field>
        </fieldset>
        <InlineAlert tone="blue">הגיל מחושב לפי שנה נוכחית פחות שנת לידה, ולא לפי תאריך יום הולדת מדויק. כשחסר נתון שנדרש לבדיקה (שנת לידה או מגדר), ההרשמה נחסמת עד להשלמתו.</InlineAlert>
        <Button type="submit" variant="primary" loading={mut.isPending}>שמירה</Button>
      </form>
    </Card>
  );
}

function SummaryTab({ w }: { w: Workshop }) {
  const [text, setText] = useState(w.summary ?? '');
  useEffect(() => setText(w.summary ?? ''), [w.summary]);
  const mut = useAction(() => save(w.id, { summary: text }), { success: 'הסיכום נשמר' });
  return (
    <Card className="p-5">
      <Field label="סיכום ומסקנות">
        <Textarea className="min-h-48" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Button variant="primary" className="mt-4" loading={mut.isPending} disabled={text === (w.summary ?? '')} onClick={() => mut.mutate(undefined)}>
        שמירה
      </Button>
    </Card>
  );
}

export default function WorkshopCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') ?? 'general');
  const [publishing, setPublishing] = useState(false);
  const [sending, setSending] = useState(false);
  const { data: w, isLoading, error, refetch } = useQuery({ queryKey: ['workshop', id], queryFn: () => api.get<Workshop>(`/workshops/${id}`) });
  const listPath = w?.kind === 'EVENT' ? '/events' : '/workshops';
  const readOnly = useEditState().readOnly;
  const canPublish = useCan('workshops', LEVEL.MANAGE);
  const regs = useQuery({ queryKey: ['registrations', id, false], queryFn: () => api.get<RegistrantRow[]>(`/workshops/${id}/registrations`, { includeCancelled: false }) });
  const unpublish = useAction(() => api.post(`/workshops/${id}/unpublish`), { success: 'הפרסום בוטל, והפעילות חזרה לטיוטה' });
  const publish = useAction(() => api.post(`/workshops/${id}/publish`), { success: 'הסטטוס עודכן ל"מפורסם באתר"', onSuccess: () => setPublishing(false) });
  // הסרה: הפעילות וההרשמות אליה נשמרות, ורק לא מוצגות
  const hide = useAction(() => api.post(`/workshops/${id}/hide`), { success: 'הפעילות הוסרה', onSuccess: () => nav(listPath) });
  const restore = useAction(() => api.post(`/workshops/${id}/unhide`), { success: 'הפעילות הוחזרה' });

  if (isLoading) return <Spinner />;
  if (error || !w) return <ErrorBlock error={error ?? new Error('הסדנה לא נמצאה')} onRetry={() => refetch()} />;

  // מפגש סיכום ופעילות הורים קבוצתית: אין הרשמה, ולכן אין לשוניות הרשמה
  const noRegistration = w.familyType === 'SUMMARY' || w.familyType === 'PARENTS_ACTIVITY';
  const tabs = [
    { value: 'general', label: 'פרטים כלליים' },
    // אירוע פנימי לא מתפרסם באתר
    ...(w.isInternal ? [] : [{ value: 'content', label: 'תוכן לאתר' }]),
    ...(noRegistration ? [] : [{ value: 'settings', label: 'הגדרות הרשמה' }, { value: 'questions', label: 'שאלות הרשמה' }]),
    ...(w.familyType === 'PARENTS_ACTIVITY' ? [] : [{ value: 'registrants', label: w.familyType === 'SUMMARY' ? `משתתפים (${w.registrantCount})` : `נרשמים (${w.registrantCount})` }]),
    ...(w.attendanceRequired ? [{ value: 'attendance', label: 'נוכחות' }] : []),
    ...(w.familyType ? [{ value: 'family', label: w.familyType === 'PARENTS_EVENING' ? 'רשימת עזר' : 'קשר משפחתי' }] : []),
    ...(LIVE_STATUSES.includes(w.status) && !w.isInternal && !noRegistration ? [{ value: 'waitlist', label: 'רשימת המתנה' }] : []),
    { value: 'reminders', label: 'תזכורות' },
    { value: 'finance', label: 'כספים' },
    ...(w.status === 'FINISHED' ? [{ value: 'summary', label: 'סיכום ומסקנות' }] : []),
  ];
  const activeTab = tabs.some((t) => t.value === tab) ? tab : 'general';

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: w.kind === 'EVENT' ? 'אירועים' : 'סדנאות', to: listPath }, { label: w.name }]}
        title={w.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Badge tone="teal">{kindLabel[w.kind]}</Badge>
            {activityText(w) && <Badge>{activityText(w)}</Badge>}
            {w.isSocial && <Badge>סוציאלי</Badge>}
            {w.isHoliday && <Badge>חג</Badge>}
            {w.isAnniversary && <Badge>יומולדת לחצר</Badge>}
            {w.isInternal && <Badge tone="amber">אירוע פנימי</Badge>}
            <Badge tone={statusTone(w.status)}>{statusLabel[w.status]}</Badge>
            {w.hidden && <Badge tone="red">הוסרה מהרשימה</Badge>}
            {w.registrationApplies && (w.registrationOpen ? <Badge tone="green">רישום פתוח</Badge> : <Badge>רישום סגור</Badge>)}
            <span>{fmtDateRange(w.startDate, w.endDate)}</span>
            {w.facilitator && <span>{w.kind === 'EVENT' ? 'אמן' : 'מנחה'}: {w.facilitator}</span>}
            <span>{w.isPaid ? fmtMoney(w.price) : 'ללא תשלום'}</span>
          </span>
        }
        actions={
          <>
            {w.status === 'PUBLISHED' && (
              <Button disabled={readOnly || !canPublish} title={canPublish ? undefined : 'ביטול פרסום דורש הרשאת ניהול'} loading={unpublish.isPending} onClick={() => unpublish.mutate(undefined)}>
                בטל פרסום באתר
              </Button>
            )}
            {w.status === 'DRAFT' && !w.isInternal && (
              <Button variant="primary" disabled={readOnly || !canPublish} title={canPublish ? undefined : 'פרסום דורש הרשאת ניהול'} onClick={() => setPublishing(true)}>
                <Send className="size-4" aria-hidden /> פרסם באתר
              </Button>
            )}
            <Button disabled={readOnly || !(regs.data ?? []).length} title={(regs.data ?? []).length ? undefined : 'אין נרשמים פעילים'} onClick={() => setSending(true)}>
              <MessageSquare className="size-4" aria-hidden /> שליחת הודעה לנרשמים
            </Button>
            {!w.isInternal && LIVE_STATUSES.includes(w.status) && (
              <Button onClick={() => window.open(siteEventUrl(w.id), '_blank', 'noopener')}>
                <ExternalLink className="size-4" aria-hidden /> לעמוד באתר
              </Button>
            )}
            {!w.isInternal && (
              <Button onClick={() => window.open(`/register/${w.id}`, '_blank')}>
                <ExternalLink className="size-4" aria-hidden /> פתח דף רישום לדוגמה
              </Button>
            )}
            <Button onClick={() => nav(listPath)}>
              <ArrowRight className="size-4" aria-hidden /> חזרה לרשימה
            </Button>
            {canPublish && (w.hidden ? (
              <Button loading={restore.isPending} onClick={() => restore.mutate(undefined)}>החזרה לרשימה</Button>
            ) : (
              <Button variant="ghost" loading={hide.isPending} onClick={() => { if (window.confirm(`להסיר את "${w.name}"? לא יימחק, ואפשר להחזיר מ"הצג מוסרות".`)) hide.mutate(undefined); }}>
                הסרה
              </Button>
            ))}
          </>
        }
      />
      <>
        <ReadOnlyBanner />
      <Tabs value={activeTab} onValueChange={setTab}>
        <TabsList tabs={tabs} />
        <TabsContent value="general"><GeneralTab w={w} />
          {w.format === 'MULTI' && <div className="mt-4"><SessionDates workshop={w} /></div>}</TabsContent>
        <TabsContent value="content"><WorkshopContentTab w={w} /></TabsContent>
        <TabsContent value="settings"><RegistrationSettingsTab w={w} /></TabsContent>
        <TabsContent value="questions"><QuestionsTab workshop={w} /></TabsContent>
        <TabsContent value="registrants"><RegistrantsTab workshop={w} /></TabsContent>
        <TabsContent value="attendance"><AttendanceTab workshop={w} /></TabsContent>
        <TabsContent value="family"><FamilyPanel workshopId={w.id} /></TabsContent>
        <TabsContent value="waitlist"><WaitlistTab workshopId={w.id} /></TabsContent>
        <TabsContent value="reminders"><RemindersTab workshopId={w.id} /></TabsContent>
        <TabsContent value="finance"><WorkshopFinanceTab workshopId={w.id} /></TabsContent>
        <TabsContent value="summary"><SummaryTab w={w} /></TabsContent>
      </Tabs>
      </>
      <SendMessageDialog open={sending} onClose={() => setSending(false)} memberIds={(regs.data ?? []).map((r) => r.memberId)} recipientLabel={`${(regs.data ?? []).length} נרשמים ל${w.name}`} related={{ type: 'WORKSHOP', id: w.id }} presetVars={{ פעילות: w.name, תאריך: fmtDate(w.startDate), שעה: w.startTime ?? '' }} />

      <Dialog
        open={publishing}
        onOpenChange={setPublishing}
        title="פרסום באתר (הדגמה)"
        description='הפעולה משנה את הסטטוס ל"מפורסם באתר" בתוך המערכת בלבד. מדובר בפרסום מדומה לצורך ה-POC, ולא יפורסם דבר באתר חיצוני.'
        footer={
          <>
            <Button variant="primary" loading={publish.isPending} onClick={() => publish.mutate(undefined)}>פרסם</Button>
            <Button onClick={() => setPublishing(false)} disabled={publish.isPending}>ביטול</Button>
          </>
        }
      />
    </>
  );
}
