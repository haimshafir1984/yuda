import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { UploadButton } from '../../components/FileUpload';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDateTime } from '../../lib/format';

interface SoonCard {
  id: number; name: string; line2: string | null; line3: string | null; imageFileId: number | null; published: boolean; sentAt: string | null; sentChannel: string | null; sentText: string | null;
  interested: { memberId: number; memberName: string; phone: string }[];
}

/** כרטיסי סדנת "בקרוב" ורשימות המתעניינים */
export default function SoonPage() {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['soon'], queryFn: () => api.get<SoonCard[]>('/soon') });
  const [editing, setEditing] = useState<SoonCard | 'new' | null>(null);
  const [sending, setSending] = useState<SoonCard | null>(null);
  const publish = useAction((v: { id: number; published: boolean }) => api.post(`/soon/${v.id}/publish`, { published: v.published }), { success: 'עודכן' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader
        title='סדנאות "בקרוב"'
        subtitle="כרטיס פרסום מוקדם. כשפותחים את הסדנה עצמה יוצרים כרטיס סדנה חדש, שלא קשור לכרטיס הזה."
        breadcrumbs={[{ label: 'סדנאות', to: '/workshops' }, { label: 'בקרוב' }]}
        actions={<>
          <Button onClick={() => window.open('/coming-soon', '_blank')}><ExternalLink className="size-4" aria-hidden /> דף ציבורי לדוגמה</Button>
          {!readOnly && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> כרטיס חדש</Button>}
        </>}
      />
      {!q.data.length && <Card><EmptyState title='אין כרטיסי "בקרוב"' /></Card>}
      <div className="space-y-3">
        {q.data.map((c) => (
          <Card key={c.id} className="p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">{c.name}</h2>
                {c.line2 && <p className="text-slate-600">{c.line2}</p>}
                {c.line3 && <p className="text-slate-600">{c.line3}</p>}
                <CardImage card={c} readOnly={readOnly} />
                <p className="mt-1">{c.sentAt ? <Badge>ההודעה נשלחה {fmtDateTime(c.sentAt)}</Badge> : c.published ? <Badge tone="green">מפורסם</Badge> : <Badge tone="amber">לא מפורסם</Badge>}</p>
              </div>
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setEditing(c)}>עריכה</Button>
                  {!c.sentAt && <Button size="sm" onClick={() => publish.mutate({ id: c.id, published: !c.published })}>{c.published ? 'הסרת פרסום' : 'פרסום'}</Button>}
                  {!c.sentAt && <Button size="sm" variant="primary" disabled={!c.interested.length} onClick={() => setSending(c)}>שליחת הודעה למתעניינים</Button>}
                </div>
              )}
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-teal-700">מתעניינים ({c.interested.length})</summary>
              <ul className="mt-1 space-y-0.5">{c.interested.map((i) => <li key={i.memberId}>{i.memberName} · <Ltr>{i.phone}</Ltr></li>)}</ul>
            </details>
          </Card>
        ))}
      </div>
      {editing && <Editor card={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {sending && <SendDialog card={sending} onClose={() => setSending(null)} />}
    </>
  );
}

/** תמונת הכרטיס באתר: תצוגה, העלאה והסרה. השמירה מיידית */
function CardImage({ card, readOnly }: { card: SoonCard; readOnly: boolean }) {
  const qc = useQueryClient();
  const path = `/soon/${card.id}/image`;
  const remove = useAction(() => api.del(path), { success: 'התמונה הוסרה', onSuccess: () => qc.invalidateQueries({ queryKey: ['soon'] }) });
  return (
    <div className="mt-2">
      {card.imageFileId ? <img src={`/api${path}?v=${card.imageFileId}`} alt={`תמונת ${card.name}`} className="mb-2 max-h-40 rounded-md border border-slate-200" /> : <p className="mb-1 text-xs text-slate-500">אין תמונה</p>}
      {!readOnly && (
        <div className="flex flex-wrap items-start gap-2">
          <UploadButton path={path} accept="image/png,image/jpeg" label={card.imageFileId ? 'החלפת תמונה' : 'העלאת תמונה'} onDone={() => qc.invalidateQueries({ queryKey: ['soon'] })} />
          {card.imageFileId && <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(undefined)}><Trash2 className="size-4" aria-hidden /> הסרה</Button>}
        </div>
      )}
    </div>
  );
}

function Editor({ card, onClose }: { card: SoonCard | null; onClose: () => void }) {
  const [f, setF] = useState({ name: card?.name ?? '', line2: card?.line2 ?? '', line3: card?.line3 ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(() => (card ? api.put(`/soon/${card.id}`, f) : api.post('/soon', f)), { success: 'נשמר', silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setErrors(e.fields) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={card ? 'עריכת כרטיס' : 'כרטיס "בקרוב" חדש'} footer={<><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <Field label="שם" required error={errors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="שורה 2" hint="לרוב: מנחה"><Input value={f.line2} onChange={(e) => setF({ ...f, line2: e.target.value })} /></Field>
        <Field label="שורה 3" hint="לרוב: תאריך ושעה"><Input value={f.line3} onChange={(e) => setF({ ...f, line3: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

function SendDialog({ card, onClose }: { card: SoonCard; onClose: () => void }) {
  const [channel, setChannel] = useState('');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useAction(() => api.post<{ result: { sent: number; notSent: number } }>(`/soon/${card.id}/send`, { channel, text }), {
    success: (r) => `${r.result.sent === 1 ? 'נשלחה הודעה אחת' : `נשלחו ${r.result.sent} הודעות`}${r.result.notSent ? `, ${r.result.notSent} לא נשלחו` : ''}`, silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setErrors(e.fields),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`הודעה ל-${card.interested.length} מתעניינים`} footer={<><Button variant="primary" loading={send.isPending} onClick={() => send.mutate(undefined)}>שליחה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <InlineAlert>שולחים פעם אחת. אחרי השליחה אי אפשר להוסיף מתעניינים, והכרטיס יורד מפרסום. בהדגמה ההודעה נשמרת בתיבת היוצאות.</InlineAlert>
        <Field label="איך לשלוח" required error={errors.channel}>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">בחרו</option><option value="SMS">SMS</option><option value="EMAIL">מייל</option></Select>
        </Field>
        <Field label="נוסח ההודעה" required error={errors.text} hint="אפשר {{שם}} ו-{{פעילות}}"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}
