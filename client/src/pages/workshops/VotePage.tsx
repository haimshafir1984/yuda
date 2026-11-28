import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, EmptyState, ErrorBlock, Input, PageHeader, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate } from '../../lib/format';

interface Board {
  proposals: { id: number; name: string; addedDate: string; published: boolean; votes: number; voters: { memberId: number; memberName: string; date: string }[] }[];
  ideas: { id: number; memberId: number; memberName: string; date: string; text: string }[];
}

/** "הצביעו והשפיעו": ניהול ההצעות והרעיונות של החברים */
export default function VotePage() {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['proposals'], queryFn: () => api.get<Board>('/proposals') });
  const [tab, setTab] = useState('proposals');
  const [name, setName] = useState('');
  const add = useAction(() => api.post('/proposals', { name, published: false }), { success: 'ההצעה נוספה', onSuccess: () => setName('') });
  const publish = useAction((v: { id: number; name: string; published: boolean }) => api.put(`/proposals/${v.id}`, { name: v.name, published: v.published }), { success: 'עודכן' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <>
      <PageHeader title="הצביעו והשפיעו" subtitle="כל חבר יכול להצביע לעד 4 הצעות בחודש." breadcrumbs={[{ label: 'סדנאות ואירועים', to: '/workshops' }, { label: 'הצביעו והשפיעו' }]}
        actions={<Button onClick={() => window.open('/vote', '_blank')}><ExternalLink className="size-4" aria-hidden /> דף ציבורי לדוגמה</Button>} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'proposals', label: `הצעות (${d.proposals.length})` }, { value: 'ideas', label: `רעיונות של חברים (${d.ideas.length})` }]} />
        <TabsContent value="proposals">
          {!readOnly && (
            <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(undefined); }}>
              <Input aria-label="שם ההצעה" placeholder="שם ההצעה" value={name} onChange={(e) => setName(e.target.value)} className="max-w-md" />
              <Button type="submit" variant="primary" disabled={!name.trim()} loading={add.isPending}>הוספת הצעה</Button>
            </form>
          )}
          {!d.proposals.length && <Card><EmptyState title="אין עדיין הצעות" /></Card>}
          <div className="space-y-2">
            {[...d.proposals].sort((a, b) => b.votes - a.votes).map((p) => (
              <Card key={p.id} className="p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><span className="font-semibold">{p.name}</span> <span className="text-slate-500">נוספה {fmtDate(p.addedDate)}</span> <Badge tone={p.published ? 'green' : 'amber'}>{p.published ? 'מפורסמת' : 'לא מפורסמת'}</Badge></div>
                  <div className="flex items-center gap-2"><b>{p.votes} הצבעות</b>{!readOnly && <Button size="sm" onClick={() => publish.mutate({ id: p.id, name: p.name, published: !p.published })}>{p.published ? 'הסרת פרסום' : 'פרסום'}</Button>}</div>
                </div>
                {p.voters.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-teal-700">מי הצביע</summary><ul>{p.voters.map((v) => <li key={v.memberId}><Link className="hover:underline" to={`/members/${v.memberId}`}>{v.memberName}</Link> · {fmtDate(v.date)}</li>)}</ul></details>}
              </Card>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="ideas">
          {!d.ideas.length && <Card><EmptyState title="עוד לא התקבלו רעיונות" /></Card>}
          <div className="space-y-2">
            {d.ideas.map((i) => (
              <Card key={i.id} className="p-3 text-sm">
                <p className="whitespace-pre-line">{i.text}</p>
                <p className="mt-1 text-slate-500"><Link className="text-teal-700 hover:underline" to={`/members/${i.memberId}`}>{i.memberName}</Link> · {fmtDate(i.date)}</p>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
