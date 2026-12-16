import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, EmptyState, ErrorBlock, Field, Input, Ltr, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { fmtDate, statusLabel } from '../../lib/format';
import FamilySectionNav from './FamilySectionNav';

interface EventRow { id: number; name: string; familyType: string; status: string; date: string | null; participants: number; pending: number }
interface MemberRow { id: number; name: string; phone: string; status: string; suitable: boolean; attendedEvening: boolean; outreach: boolean }
interface Data { types: Record<string, string>; events: EventRow[]; members: MemberRow[] }

export default function FamilyPage() {
  const { readOnly } = useEditState();
  const { can } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState('events');
  const [outreachFor, setOutreachFor] = useState('');
  const [filter, setFilter] = useState({ suitable: false, never: false, outreach: false, search: '' });
  const q = useQuery({ queryKey: ['family', outreachFor], queryFn: () => api.get<Data>('/family', { outreachFor }), placeholderData: (prev) => prev });
  const suitable = useAction((v: { id: number; suitable: boolean }) => api.put(`/family/members/${v.id}`, { suitable: v.suitable }));
  const outreach = useAction((v: { memberId: number; marked: boolean }) => api.put(`/family/events/${outreachFor}/outreach`, v));

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const evenings = d.events.filter((e) => e.familyType === 'PARENTS_EVENING');
  const members = d.members.filter((m) =>
    (!filter.suitable || m.suitable) && (!filter.never || !m.attendedEvening) && (!filter.outreach || m.outreach)
    && (!filter.search.trim() || m.name.includes(filter.search.trim()) || m.phone.includes(filter.search.trim())));

  const eventCols: Column<EventRow>[] = [
    { key: 'n', header: 'שם', cell: (e) => (can('workshops') ? <Link to={`/workshops/${e.id}`} className="font-medium text-teal-700 hover:underline">{e.name}</Link> : <span className="font-medium">{e.name}</span>) },
    { key: 't', header: 'סוג', cell: (e) => d.types[e.familyType] },
    { key: 'd', header: 'תאריך', cell: (e) => fmtDate(e.date) },
    { key: 's', header: 'סטטוס', cell: (e) => <Badge>{statusLabel[e.status as keyof typeof statusLabel] ?? e.status}</Badge> },
    { key: 'p', header: 'משתתפים', cell: (e) => e.participants },
    { key: 'w', header: 'ממתינים לאישור', cell: (e) => (e.pending ? <Badge tone="amber">{e.pending}</Badge> : 0) },
  ];
  const memberCols: Column<MemberRow>[] = [
    { key: 'n', header: 'שם', cell: (m) => <Link to={`/members/${m.id}`} className="font-medium text-teal-700 hover:underline">{m.name}</Link> },
    { key: 'p', header: 'טלפון', cell: (m) => <Ltr>{m.phone}</Ltr> },
    { key: 'a', header: 'השתתף בערב הורים', cell: (m) => (m.attendedEvening ? 'כן' : 'עדיין לא') },
    { key: 's', header: 'מתאים לערב הורים / לעזרה משפחתית', cell: (m) => <input type="checkbox" className="size-4 accent-teal-600" aria-label={`${m.name} מתאים לערב הורים`} checked={m.suitable} disabled={readOnly} onChange={(e) => suitable.mutate({ id: m.id, suitable: e.target.checked })} /> },
    ...(outreachFor ? [{ key: 'o', header: 'לפנות אליו', cell: (m: MemberRow) => <input type="checkbox" className="size-4 accent-amber-600" aria-label={`לפנות אל ${m.name}`} checked={m.outreach} disabled={readOnly} onChange={(e) => outreach.mutate({ memberId: m.id, marked: e.target.checked })} /> }] : []),
  ];

  return (
    <>
      <PageHeader title="קשר משפחתי" subtitle="ערבי הורים, מפגשי סיכום ופעילות הורים, ורשימות לקראת ערב הורים" breadcrumbs={[{ label: 'קשר משפחתי' }]} />
      <FamilySectionNav />
      {can('workshops', 2) && (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => nav('/workshops/new?kind=EVENT&family=PARENTS_EVENING')}>ערב הורים חדש</Button>
          <Button onClick={() => nav('/workshops/new?kind=EVENT&family=PARENTS_ACTIVITY')}>פעילות הורים קבוצתית חדשה</Button>
        </div>
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'events', label: 'אירועים' }, { value: 'people', label: 'רשימות לקראת ערב הורים' }]} />
        <TabsContent value="events">
          <Card>
            <DataTable caption="אירועי קשר משפחתי" columns={eventCols} rows={d.events} rowKey={(e) => e.id} empty={<EmptyState title="אין עדיין אירועים" text="פותחים אירוע באזור הסדנאות והאירועים, ובלשונית קשר משפחתי בוחרים את הסוג." />} />
          </Card>
        </TabsContent>
        <TabsContent value="people">
          <Card>
            <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 p-3">
              <Field label="חיפוש" className="min-w-48"><Input type="search" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} /></Field>
              <Field label="סימון למי לפנות לקראת" className="min-w-56">
                <Select value={outreachFor} onChange={(e) => { setOutreachFor(e.target.value); if (!e.target.value) setFilter({ ...filter, outreach: false }); }}>
                  <option value="">בלי סימון</option>
                  {evenings.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </Field>
              <Checkbox label="רק מי שסומנו כמתאימים" checked={filter.suitable} onChange={(v) => setFilter({ ...filter, suitable: v })} />
              <Checkbox label="רק מי שלא השתתפו עד כה" checked={filter.never} onChange={(v) => setFilter({ ...filter, never: v })} />
              {outreachFor && <Checkbox label="רק מי שסימנו לפנייה" checked={filter.outreach} onChange={(v) => setFilter({ ...filter, outreach: v })} />}
              <span className="text-sm text-slate-500">{members.length} חברים</span>
            </div>
            <DataTable caption="רשימת חברים לקראת ערב הורים" columns={memberCols} rows={members} rowKey={(m) => m.id} empty={<EmptyState title="לא נמצאו חברים" />} />
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}
