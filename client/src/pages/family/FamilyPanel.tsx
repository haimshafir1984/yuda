import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Select, Spinner, MemberCardLink } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { PeopleList } from './FamilyPeople';

interface Guest { id: number; relation: string; relationOther: string | null; attendance: Record<string, string> }
interface Reg { id: number; memberId: number; memberName: string; approval: string | null; familyChoice: string | null; guests: Guest[] }
interface Data {
  familyType: string | null;
  linkedWorkshopId: number | null;
  linkedWorkshopName: string | null;
  types: Record<string, string>;
  relations: Record<string, string>;
  choices: Record<string, string>;
  parentsEvenings: { id: number; name: string }[];
  sessions: { id: number; date: string }[];
  registrations: Reg[];
  parents: { id: number; memberId: number; memberName: string; relation: string }[];
}

const guestName = (d: Data, g: Guest) => (g.relation === 'OTHER' ? g.relationOther ?? 'אחר' : d.relations[g.relation]);

/** לשונית "קשר משפחתי" בכרטיס פעילות: סוג הפעילות, אישור הרשמות, אורחים ומשתתפי פעילות הורים */
export default function FamilyPanel({ workshopId }: { workshopId: number }) {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['workshop-family', workshopId], queryFn: () => api.get<Data>(`/workshops/${workshopId}/family`) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <Settings key={`${d.familyType}-${d.linkedWorkshopId}`} workshopId={workshopId} d={d} readOnly={readOnly} />
      {d.familyType === 'PARENTS_EVENING' && <Evening d={d} readOnly={readOnly} workshopId={workshopId} />}
      {d.familyType === 'SUMMARY' && (
        <InlineAlert tone="blue">
          מפגש סיכום של <Link className="underline" to={`/workshops/${d.linkedWorkshopId}`}>{d.linkedWorkshopName}</Link>. אין בו הרשמה מהאתר: את המשתתפים מוסיפים בלשונית "נרשמים", ונוכחות מסמנים כרגיל.
        </InlineAlert>
      )}
      {d.familyType === 'PARENTS_ACTIVITY' && <ParentsActivity workshopId={workshopId} d={d} readOnly={readOnly} />}
    </div>
  );
}

function Settings({ workshopId, d, readOnly }: { workshopId: number; d: Data; readOnly: boolean }) {
  const [type, setType] = useState(d.familyType ?? '');
  const [linked, setLinked] = useState(String(d.linkedWorkshopId ?? ''));
  const [error, setError] = useState('');
  const save = useAction(() => api.put(`/workshops/${workshopId}/family`, { familyType: type || null, linkedWorkshopId: Number(linked) || null }), {
    success: 'נשמר', silentCodes: ['VALIDATION', 'FAMILY_TYPE_IN_USE'],
    onSuccess: () => setError(''),
    onError: (e: ApiError) => setError(e.fields.linkedWorkshopId ?? e.message),
  });
  const dirty = type !== (d.familyType ?? '') || (type === 'SUMMARY' && linked !== String(d.linkedWorkshopId ?? ''));
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="שייך לאזור קשר משפחתי בתור" className="min-w-72">
          <Select value={type} disabled={readOnly} onChange={(e) => setType(e.target.value)}>
            <option value="">לא שייך</option>
            {Object.entries(d.types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        {type === 'SUMMARY' && (
          <Field label="ערב ההורים שאותו מסכמים" required className="min-w-64">
            <Select value={linked} disabled={readOnly} onChange={(e) => setLinked(e.target.value)}>
              <option value="">בחרו</option>
              {d.parentsEvenings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
        )}
        <Button variant="primary" disabled={readOnly || !dirty} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
      </div>
      {error && <InlineAlert tone="red">{error}</InlineAlert>}
    </Card>
  );
}

function Evening({ d, readOnly, workshopId }: { d: Data; readOnly: boolean; workshopId: number }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState<Reg | null>(null);
  const decide = useAction((v: { id: number; what: 'approve' | 'reject' }) => api.post(`/registrations/${v.id}/${v.what}`), { success: 'ההרשמה עודכנה' });
  const mark = useAction((v: { sessionId: number; guestId: number; status: string | null }) => api.put(`/sessions/${v.sessionId}/guest-attendance`, { guestId: v.guestId, status: v.status }));
  const pending = d.registrations.filter((r) => r.approval === 'PENDING');
  const approved = d.registrations.filter((r) => r.approval !== 'PENDING');

  return (
    <>
      {pending.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">ממתינים לאישור ({pending.length})</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><b>{r.memberName}</b>{r.familyChoice ? ` · ${d.choices[r.familyChoice]}` : ''}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="primary" disabled={readOnly} onClick={() => decide.mutate({ id: r.id, what: 'approve' })}>אישור</Button>
                  <Button size="sm" variant="danger" disabled={readOnly} onClick={() => decide.mutate({ id: r.id, what: 'reject' })}>דחייה</Button>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">אישור שולח את אישור ההרשמה והתזכורות. בדחייה לא נשלחת הודעה: מעדכנים את החבר ישירות.</p>
        </Card>
      )}
      {can('family') && (
        <Card className="p-4">
          <h2 className="mb-1 font-semibold">רשימת עזר</h2>
          <p className="mb-3 text-sm text-slate-500">מי סומנו כמתאימים, מי עוד לא השתתפו, וסימון למי לפנות לקראת הערב. הסימון "מתאים" מתעדכן גם בכרטיס החבר.</p>
          <PeopleList outreachFor={workshopId} />
        </Card>
      )}
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">משתתפים ואורחים</h2>
        <p className="mb-3 text-sm text-slate-500">לכל משתתף עד שני אורחים. נוכחות של חברים ואורחים מסמנים בלשונית "נוכחות" (וגם כאן לאורחים).</p>
        {!approved.length && <EmptyState title="אין עדיין משתתפים" text="מוסיפים משתתפים בלשונית נרשמים, ואז מגדירים להם אורחים כאן." />}
        <ul className="divide-y divide-slate-100">
          {approved.map((r) => (
            <li key={r.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{r.memberName}</span>
                <span className="flex items-center gap-3"><Button size="sm" disabled={readOnly} onClick={() => setEditing(r)}>אורחים</Button><MemberCardLink id={r.memberId} /></span>
              </div>
              {!r.guests.length && <p className="text-slate-500">בלי אורחים</p>}
              {r.guests.map((g) => (
                <div key={g.id} className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge>{guestName(d, g)}</Badge>
                  {d.sessions.map((s) => (
                    <label key={s.id} className="flex items-center gap-1 text-slate-600">
                      {d.sessions.length > 1 && <span>{fmtDate(s.date)}</span>}
                      <Select aria-label={`נוכחות ${guestName(d, g)} של ${r.memberName} ב-${fmtDate(s.date)}`} className="!w-32 !py-1" disabled={readOnly} value={g.attendance[s.id] ?? ''} onChange={(e) => mark.mutate({ sessionId: s.id, guestId: g.id, status: e.target.value || null })}>
                        <option value="">לא סומן</option>
                        <option value="PRESENT">הגיע/ה</option>
                        <option value="ABSENT">לא הגיע/ה</option>
                      </Select>
                    </label>
                  ))}
                </div>
              ))}
            </li>
          ))}
        </ul>
      </Card>
      {editing && <GuestsDialog reg={editing} relations={d.relations} onClose={() => setEditing(null)} />}
    </>
  );
}

function GuestsDialog({ reg, relations, onClose }: { reg: Reg; relations: Record<string, string>; onClose: () => void }) {
  const [guests, setGuests] = useState(reg.guests.map((g) => ({ id: g.id as number | undefined, relation: g.relation, relationOther: g.relationOther ?? '' })));
  const [error, setError] = useState('');
  const save = useAction(() => api.put(`/registrations/${reg.id}/guests`, { guests }), { success: 'האורחים נשמרו', silentCodes: ['VALIDATION'], onSuccess: onClose, onError: (e: ApiError) => setError(Object.values(e.fields)[0] ?? e.message) });
  const set = (i: number, patch: Partial<(typeof guests)[number]>) => setGuests(guests.map((g, j) => (i === j ? { ...g, ...patch } : g)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`אורחים של ${reg.memberName}`} footer={<><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-2">
        {guests.map((g, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select aria-label="קשר" className="!w-32" value={g.relation} onChange={(e) => set(i, { relation: e.target.value })}>
              {Object.entries(relations).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
            {g.relation === 'OTHER' && <Input aria-label="פירוט הקשר" placeholder="מה הקשר?" className="!w-40" value={g.relationOther} onChange={(e) => set(i, { relationOther: e.target.value })} />}
            <Button variant="ghost" aria-label="הסרת אורח" onClick={() => setGuests(guests.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
          </div>
        ))}
        {guests.length < 2 && <Button size="sm" onClick={() => setGuests([...guests, { id: undefined, relation: 'FATHER', relationOther: '' }])}><Plus className="size-4" aria-hidden /> אורח</Button>}
        {error && <InlineAlert tone="red">{error}</InlineAlert>}
      </div>
    </Dialog>
  );
}

function ParentsActivity({ workshopId, d, readOnly }: { workshopId: number; d: Data; readOnly: boolean }) {
  const [member, setMember] = useState<PickedMember | null>(null);
  const [relation, setRelation] = useState('');
  const add = useAction(() => api.post(`/workshops/${workshopId}/parents`, { memberId: member!.id, relation }), { success: 'ההורה נוסף', onSuccess: () => { setMember(null); setRelation(''); } });
  const remove = useAction((id: number) => api.del(`/workshops/${workshopId}/parents/${id}`), { success: 'הוסר' });
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">הורים שהשתתפו ({d.parents.length})</h2>
      <ul className="divide-y divide-slate-100 text-sm">
        {d.parents.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 py-2">
            <span>{d.relations[p.relation]} של <Link to={`/members/${p.memberId}`} className="text-teal-700 hover:underline">{p.memberName}</Link></span>
            <Button size="sm" variant="ghost" aria-label={`הסרת ${d.relations[p.relation]} של ${p.memberName}`} disabled={readOnly} onClick={() => remove.mutate(p.id)}><Trash2 className="size-4" aria-hidden /></Button>
          </li>
        ))}
        {!d.parents.length && <li className="py-2 text-slate-500">עדיין לא סומנו משתתפים.</li>}
      </ul>
      {!readOnly && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <MemberPicker value={member} onChange={setMember} selectable />
          <div className="flex flex-wrap items-end gap-2">
            <Field label="סוג הקרבה לחבר" className="min-w-40">
              <Select value={relation} onChange={(e) => setRelation(e.target.value)}>
                <option value="">בחרו</option>
                <option value="FATHER">אבא</option>
                <option value="MOTHER">אמא</option>
              </Select>
            </Field>
            <Button variant="primary" disabled={!member || !relation} loading={add.isPending} onClick={() => add.mutate(undefined)}>הוספה</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
