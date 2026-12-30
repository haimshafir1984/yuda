import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, Input, Ltr, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, statusLabel } from '../../lib/format';
import type { WorkshopStatus } from '../../lib/types';
import { RemoveButton, RemovedList } from '../../components/Removed';

/** תכנית סדרה (למשל "החצר של יודית"): תכנית גג שהאירועים שלה מסומנים כשייכים אליה, ומנוהלת ע"י אחד מחברי החצר */
interface Program { id: number; name: string; active: boolean; coordinator: { id: number; fullName: string; phone: string } | null }
type ProgramRow = Program & { eventsCount: number };
interface ProgramEvent { id: number; name: string; kind: string; status: WorkshopStatus; firstDate: string | null; sessions: number; participants: number }
type ProgramDetail = Program & { events: ProgramEvent[] };

const activeBadge = (active: boolean) => <Badge tone={active ? 'green' : 'gray'}>{active ? 'פעילה' : 'לא פעילה'}</Badge>;

function ProgramDialog({ program, onClose }: { program: ProgramDetail | 'new'; onClose: () => void }) {
  const nav = useNavigate();
  const existing = program === 'new' ? null : program;
  const [name, setName] = useState(existing?.name ?? '');
  const [coordinator, setCoordinator] = useState<PickedMember | null>(existing?.coordinator ? { id: existing.coordinator.id, name: existing.coordinator.fullName } : null);
  const save = useAction(
    () => {
      const body = { name, coordinatorMemberId: coordinator?.id ?? null };
      return existing ? api.put<ProgramDetail>(`/series-programs/${existing.id}`, body) : api.post<ProgramDetail>('/series-programs', body);
    },
    { success: 'התכנית נשמרה', onSuccess: (p) => { onClose(); if (!existing) nav(`/series-programs/${p.id}`); } },
  );
  return (
    <Dialog
      open onOpenChange={(o) => !o && onClose()} wide title={existing ? 'עריכת תכנית סדרה' : 'תכנית סדרה חדשה'}
      footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}
    >
      <div className="space-y-4">
        <Field label="שם התכנית" required><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div>
          <p className="mb-1 text-sm font-medium text-slate-700">מנהל התכנית (אחד מחברי החצר)</p>
          <MemberPicker value={coordinator} onChange={setCoordinator} selectable />
        </div>
      </div>
    </Dialog>
  );
}

export function SeriesProgramsPage() {
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['series-programs'], queryFn: () => api.get<ProgramRow[]>('/series-programs') });
  const columns: Column<ProgramRow>[] = [
    { key: 'n', header: 'שם התכנית', cell: (p) => <span className="font-medium">{p.name}</span> },
    { key: 'c', header: 'מנהל התכנית', cell: (p) => p.coordinator?.fullName ?? '—' },
    { key: 'e', header: 'אירועים וסדנאות', cell: (p) => p.eventsCount },
    { key: 's', header: 'מצב', cell: (p) => activeBadge(p.active) },
  ];
  return (
    <>
      <PageHeader
        title="תכניות סדרה" subtitle="תכנית גג שתחתיה מפגשים, למשל החצר של יודית." breadcrumbs={[{ label: 'תכניות סדרה' }]}
        actions={<Button variant="primary" disabled={!canEdit} onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> תכנית חדשה</Button>}
      />
      <Card>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBlock error={list.error} onRetry={() => list.refetch()} /> : (
          <DataTable caption="תכניות סדרה" columns={columns} rows={list.data ?? []} rowKey={(p) => p.id} onRowClick={(p) => nav(`/series-programs/${p.id}`)} empty={<EmptyState title="אין תכניות סדרה" />} />
        )}
      </Card>
      <RemovedList kind="programs" />
      {creating && <ProgramDialog program="new" onClose={() => setCreating(false)} />}
    </>
  );
}

export function SeriesProgramPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['series-program', id], queryFn: () => api.get<ProgramDetail>(`/series-programs/${id}`) });
  const toggle = useAction((active: boolean) => api.put(`/series-programs/${id}`, { active }), { success: 'נשמר' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const columns: Column<ProgramEvent>[] = [
    { key: 'n', header: 'שם', cell: (e) => <span className="font-medium">{e.name}</span> },
    { key: 'k', header: 'סוג', cell: (e) => (e.kind === 'EVENT' ? 'אירוע' : 'סדנה') },
    { key: 'd', header: 'תאריך', cell: (e) => (e.firstDate ? fmtDate(e.firstDate) : 'טרם נקבע') },
    { key: 'm', header: 'מפגשים', cell: (e) => e.sessions },
    { key: 'p', header: 'רשומים', cell: (e) => e.participants },
    { key: 's', header: 'סטטוס', cell: (e) => statusLabel[e.status] },
  ];
  return (
    <>
      <PageHeader
        title={<span className="inline-flex flex-wrap items-center gap-2">{p.name} {activeBadge(p.active)}</span>}
        breadcrumbs={[{ label: 'תכניות סדרה', to: '/series-programs' }, { label: p.name }]}
        subtitle={p.coordinator ? <>מנהל התכנית: <Link className="text-teal-700 hover:underline" to={`/members/${p.coordinator.id}`}>{p.coordinator.fullName}</Link> · <Ltr>{p.coordinator.phone}</Ltr></> : 'לא הוגדר מנהל לתכנית'}
        actions={<>
          <Button disabled={!canEdit} onClick={() => setEditing(true)}>עריכה</Button>
          <Button disabled={!canEdit} loading={toggle.isPending} onClick={() => toggle.mutate(!p.active)}>{p.active ? 'סימון כלא פעילה' : 'החזרה לפעילות'}</Button>
          <RemoveButton kind="programs" id={p.id} name={p.name} onDone={() => nav('/series-programs')} />
        </>}
      />
      <Card>
        <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">האירועים והסדנאות של התכנית</h2>
        <DataTable caption="אירועי התכנית" columns={columns} rows={p.events} rowKey={(e) => e.id} onRowClick={(e) => nav(`/workshops/${e.id}`)} empty={<EmptyState title="עוד אין אירועים בתכנית" text="כשמקימים אירוע או סדנה, בוחרים בסוג ״של תכנית סדרה״ ואת התכנית הזאת." />} />
      </Card>
      {editing && <ProgramDialog program={p} onClose={() => setEditing(false)} />}
    </>
  );
}
