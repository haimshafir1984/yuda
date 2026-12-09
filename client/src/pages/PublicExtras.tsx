import BrandLogo from '../components/BrandLogo';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge, Button, Card, ErrorBlock, Field, InlineAlert, Input, Spinner, Textarea } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDate } from '../lib/format';

/** דפים ציבוריים: קישור התזכורת (אישור וביטול), "בקרוב", ו"הצביעו והשפיעו" */
function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">דף הדגמה (POC): ללא אימות זהות מאובטח</div>
      <main className="mx-auto max-w-xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        <Card className="space-y-4 p-5">
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          {children}
        </Card>
      </main>
    </div>
  );
}
const message = (e: unknown) => (e instanceof ApiError ? (e.code === 'VALIDATION' ? Object.values(e.fields)[0] ?? e.message : e.message) : 'אירעה שגיאה. נסו שוב');
const Done = ({ text }: { text: string }) => (
  <div role="status" className="flex flex-col items-center gap-2 py-4 text-center"><CheckCircle2 className="size-10 text-emerald-600" aria-hidden /><p>{text}</p></div>
);

interface Rsvp { firstName: string; name: string; date: string | null; startTime: string | null; isPaid: boolean; multi: boolean; state: 'ACTIVE' | 'CANCELLED' | 'OVER'; confirmed: boolean }

export function RsvpPage() {
  const { token } = useParams();
  const info = useQuery({ queryKey: ['rsvp', token], queryFn: () => api.get<Rsvp>(`/public/rsvp/${token}`), retry: false });
  const [confirming, setConfirming] = useState(false);
  const confirm = useMutation({ mutationFn: () => api.post<Rsvp>(`/public/rsvp/${token}/confirm`), onSuccess: () => void info.refetch() });
  const cancel = useMutation({ mutationFn: () => api.post<{ message: string }>(`/public/rsvp/${token}/cancel`) });
  if (info.isLoading) return <Spinner />;
  if (info.error || !info.data) return <Shell title="הקישור לא נמצא"><ErrorBlock error={info.error} /></Shell>;
  const d = info.data;
  return (
    <Shell title={d.name}>
      {cancel.data ? <Done text={cancel.data.message} /> : d.state === 'CANCELLED' ? <InlineAlert>ההרשמה כבר בוטלה.</InlineAlert> : d.state === 'OVER' ? <InlineAlert>הפעילות הסתיימה.</InlineAlert> : (
        <>
          <p>שלום {d.firstName}, {d.multi ? 'המפגש הקרוב' : 'הפעילות'} ב-{fmtDate(d.date)}{d.startTime ? ` בשעה ${d.startTime}` : ''}.</p>
          {d.confirmed ? <p><Badge tone="green">אישרת הגעה</Badge></p> : <Button variant="primary" className="w-full" loading={confirm.isPending} onClick={() => confirm.mutate()}>אני אגיע</Button>}
          {!confirming ? (
            <Button variant="danger" className="w-full" onClick={() => setConfirming(true)}>לא אוכל להגיע, לבטל את ההשתתפות</Button>
          ) : (
            <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-medium">לבטל את ההשתתפות? {d.multi && 'הביטול מסיר אותך מכל הסדנה.'}</p>
              {d.isPaid && <p className="text-sm">לצערנו אין החזר על דמי רישום.</p>}
              <div className="flex gap-2">
                <Button variant="primary" className="!bg-red-600 hover:!bg-red-700" loading={cancel.isPending} onClick={() => cancel.mutate()}>כן, לבטל</Button>
                <Button onClick={() => setConfirming(false)}>חזרה</Button>
              </div>
            </div>
          )}
          {(confirm.error || cancel.error) && <InlineAlert tone="red">{message(confirm.error ?? cancel.error)}</InlineAlert>}
        </>
      )}
    </Shell>
  );
}

interface ShabbatInfo { firstName: string; date: string; state: 'OPEN' | 'EXPIRED' | 'CANCELLED' | 'OVER'; answer: 'CONFIRMED' | 'DECLINED' | null; expiresAt: string }

/** הקישור האישי להזמנה לסעודת שבת: אישור או ביטול הגעה. אחרי תום הזמן שנקבע אי אפשר לאשר */
export function ShabbatRsvpPage() {
  const { token } = useParams();
  const info = useQuery({ queryKey: ['shabbat-rsvp', token], queryFn: () => api.get<ShabbatInfo>(`/public/shabbat/${token}`), retry: false });
  const answer = useMutation({ mutationFn: (a: 'confirm' | 'decline') => api.post<ShabbatInfo>(`/public/shabbat/${token}/${a}`), onSuccess: () => void info.refetch() });
  if (info.isLoading) return <Spinner />;
  if (info.error || !info.data) return <Shell title="הקישור לא נמצא"><ErrorBlock error={info.error} /></Shell>;
  const d = info.data;
  const blocked = { EXPIRED: 'הזמן שנקבע לתשובה חלף, ולכן כבר אי אפשר לאשר. אפשר לפנות אלינו.', CANCELLED: 'הסעודה בוטלה.', OVER: 'הסעודה כבר התקיימה.' } as const;
  return (
    <Shell title="הזמנה לסעודת שבת">
      {d.state !== 'OPEN' ? <InlineAlert>{blocked[d.state]}</InlineAlert> : (
        <>
          <p>שלום {d.firstName}, אנחנו מזמינים אותך לסעודת שבת בחצר של יודה ב-{fmtDate(d.date)}.</p>
          {d.answer && <p><Badge tone={d.answer === 'CONFIRMED' ? 'green' : 'gray'}>{d.answer === 'CONFIRMED' ? 'אישרת הגעה' : 'עדכנת שלא תגיע/י'}</Badge></p>}
          {d.answer !== 'CONFIRMED' && <Button variant="primary" className="w-full" loading={answer.isPending} onClick={() => answer.mutate('confirm')}>אני אגיע</Button>}
          {d.answer !== 'DECLINED' && <Button className="w-full" loading={answer.isPending} onClick={() => answer.mutate('decline')}>לא אוכל להגיע</Button>}
          {answer.error && <InlineAlert tone="red">{message(answer.error)}</InlineAlert>}
        </>
      )}
    </Shell>
  );
}

const PhoneField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Field label="מספר טלפון של חבר/ה" hint="לחברי הארגון בלבד"><Input type="tel" ltr autoComplete="tel" value={value} onChange={(e) => onChange(e.target.value)} /></Field>
);

export function ComingSoonPage() {
  const list = useQuery({ queryKey: ['public-soon'], queryFn: () => api.get<{ id: number; name: string; line2: string | null; line3: string | null }[]>('/public/soon') });
  const [phone, setPhone] = useState('');
  const [joined, setJoined] = useState<number[]>([]);
  const join = useMutation({ mutationFn: (id: number) => api.post(`/public/soon/${id}/interest`, { phone }), onSuccess: (_r, id) => setJoined((p) => [...p, id]) });
  return (
    <Shell title="בקרוב">
      {list.isLoading ? <Spinner /> : !list.data?.length ? <p className="text-slate-600">אין כרגע סדנאות בקרוב.</p> : (
        <>
          <PhoneField value={phone} onChange={setPhone} />
          {join.error && <InlineAlert tone="red">{message(join.error)}</InlineAlert>}
          <ul className="space-y-2">
            {list.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 p-3">
                <div><p className="font-semibold">{c.name}</p>{c.line2 && <p className="text-sm text-slate-600">{c.line2}</p>}{c.line3 && <p className="text-sm text-slate-600">{c.line3}</p>}</div>
                {joined.includes(c.id) ? <Badge tone="green">נעדכן אותך</Badge> : <Button size="sm" disabled={!phone.trim()} onClick={() => join.mutate(c.id)}>עדכנו אותי כשנפתח</Button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Shell>
  );
}

export function PublicVotePage() {
  const list = useQuery({ queryKey: ['public-vote'], queryFn: () => api.get<{ id: number; name: string }[]>('/public/vote') });
  const [phone, setPhone] = useState('');
  const [idea, setIdea] = useState('');
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const fail = (e: unknown) => setNote({ tone: 'red', text: message(e) });
  const vote = useMutation({ mutationFn: (proposalId: number) => api.post<{ remaining: number }>('/public/vote', { phone, proposalId }), onSuccess: (r) => setNote({ tone: 'green', text: `ההצבעה נקלטה. נשארו לך ${r.remaining} הצבעות החודש.` }), onError: fail });
  const send = useMutation({ mutationFn: () => api.post('/public/vote/idea', { phone, text: idea }), onSuccess: () => { setIdea(''); setNote({ tone: 'green', text: 'הרעיון נשלח, תודה!' }); }, onError: fail });
  return (
    <Shell title="הצביעו והשפיעו">
      <PhoneField value={phone} onChange={(v) => { setPhone(v); setNote(null); }} />
      {note && <InlineAlert tone={note.tone}>{note.text}</InlineAlert>}
      {list.isLoading ? <Spinner /> : (
        <ul className="space-y-2">
          {list.data?.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 p-3">
              <span>{p.name}</span>
              <Button size="sm" disabled={!phone.trim() || vote.isPending} onClick={() => vote.mutate(p.id)} aria-label={`הצבעה ל${p.name}`}>להצביע</Button>
            </li>
          ))}
          {!list.data?.length && <li className="text-slate-600">אין כרגע הצעות להצבעה.</li>}
        </ul>
      )}
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <Field label="יש לך רעיון?"><Textarea value={idea} onChange={(e) => setIdea(e.target.value)} /></Field>
        <Button disabled={!phone.trim() || !idea.trim()} loading={send.isPending} onClick={() => send.mutate()}>שליחת הרעיון</Button>
      </div>
    </Shell>
  );
}
