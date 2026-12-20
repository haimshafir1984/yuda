import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Card, Checkbox, Column, DataTable, EmptyState, ErrorBlock, Field, Input, Ltr, PageHeader, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { PlansTable } from './FamilyExtras';

interface MemberRow { id: number; name: string; phone: string; status: string; suitable: boolean; attendedEvening: boolean; outreach: boolean }
interface Data { members: MemberRow[] }

/**
 * רשימת אנשים שסומנו כמתאימים לערב הורים או לעזרה ברכיב משפחתי.
 * עם outreachFor (מזהה ערב הורים): "רשימת עזר" של אותו ערב, עם עמודת "לפנות אליו" מההתחלה.
 */
export function PeopleList({ outreachFor }: { outreachFor?: number }) {
  const { readOnly } = useEditState();
  const [filter, setFilter] = useState({ suitable: false, never: false, outreach: false, search: '' });
  const q = useQuery({ queryKey: ['family', outreachFor ?? ''], queryFn: () => api.get<Data>('/family', { outreachFor: outreachFor ?? '' }), placeholderData: (prev) => prev });
  const suitable = useAction((v: { id: number; suitable: boolean }) => api.put(`/family/members/${v.id}`, { suitable: v.suitable }));
  const outreach = useAction((v: { memberId: number; marked: boolean }) => api.put(`/family/events/${outreachFor}/outreach`, v));
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const members = q.data.members.filter((m) =>
    (!filter.suitable || m.suitable) && (!filter.never || !m.attendedEvening) && (!filter.outreach || m.outreach)
    && (!filter.search.trim() || m.name.includes(filter.search.trim()) || m.phone.includes(filter.search.trim())));
  const cols: Column<MemberRow>[] = [
    { key: 'n', header: 'שם', cell: (m) => <Link to={`/members/${m.id}`} className="font-medium text-teal-700 hover:underline">{m.name}</Link> },
    { key: 'p', header: 'טלפון', cell: (m) => <Ltr>{m.phone}</Ltr> },
    { key: 'a', header: 'השתתף בערב הורים', cell: (m) => (m.attendedEvening ? 'כן' : 'עדיין לא') },
    { key: 's', header: 'מתאים לערב הורים / לעזרה משפחתית', cell: (m) => <input type="checkbox" className="size-4 accent-teal-600" aria-label={`${m.name} מתאים לערב הורים`} checked={m.suitable} disabled={readOnly} onChange={(e) => suitable.mutate({ id: m.id, suitable: e.target.checked })} /> },
    ...(outreachFor ? [{ key: 'o', header: 'לפנות אליו', cell: (m: MemberRow) => <input type="checkbox" className="size-4 accent-amber-600" aria-label={`לפנות אל ${m.name}`} checked={m.outreach} disabled={readOnly} onChange={(e) => outreach.mutate({ memberId: m.id, marked: e.target.checked })} /> }] : []),
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 p-3">
        <Field label="חיפוש" className="min-w-48"><Input type="search" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} /></Field>
        <Checkbox label="רק מי שסומנו כמתאימים" checked={filter.suitable} onChange={(v) => setFilter({ ...filter, suitable: v })} />
        <Checkbox label="רק מי שלא השתתפו עד כה" checked={filter.never} onChange={(v) => setFilter({ ...filter, never: v })} />
        {outreachFor && <Checkbox label="רק מי שסימנו לפנייה" checked={filter.outreach} onChange={(v) => setFilter({ ...filter, outreach: v })} />}
        <span className="text-sm text-slate-500">{members.length} חברים</span>
      </div>
      <DataTable caption={outreachFor ? 'רשימת עזר לערב ההורים' : 'אנשים שמתאימים לערב הורים או לעזרה משפחתית'} columns={cols} rows={members} rowKey={(m) => m.id} empty={<EmptyState title="לא נמצאו חברים" />} />
    </Card>
  );
}

/** "תכניות ואנשים": לשונית אנשים (מתאימים לערב הורים / עזרה משפחתית) ולשונית תכניות אישיות */
export default function FamilyPeoplePage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const showPlans = can('socialWork');
  const tab = params.get('tab') === 'plans' && showPlans ? 'plans' : 'people';
  return (
    <>
      <PageHeader title="תכניות ואנשים" subtitle="אנשים שמתאימים לערב הורים או לעזרה ברכיב משפחתי, ותכניות אישיות עם צורך בקשרים משפחתיים" breadcrumbs={[{ label: 'קשר משפחתי', to: '/family' }, { label: 'תכניות ואנשים' }]} />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'plans' ? { tab: 'plans' } : {})}>
        <TabsList tabs={[{ value: 'people', label: 'אנשים' }, ...(showPlans ? [{ value: 'plans', label: 'תכניות אישיות' }] : [])]} />
        <TabsContent value="people"><PeopleList /></TabsContent>
        {showPlans && <TabsContent value="plans"><PlansTable /></TabsContent>}
      </Tabs>
    </>
  );
}
