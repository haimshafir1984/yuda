import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../components/toast';
import { Card, EmptyState, ErrorBlock, Ltr, PageHeader, Select, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useEditState } from '../lib/auth';
import { fmtDateTime } from '../lib/format';

interface ContactMessage {
  id: number; name: string; phone: string | null; email: string | null; message: string;
  status: keyof typeof STATUS; handledBy: string | null; createdAt: string;
}
const STATUS = {
  NEW: 'חדש', IN_PROGRESS: 'בטיפול', HANDLED_EMAIL: 'טופל - בהתכתבות במייל', HANDLED_PHONE: 'טופל - בשיחת טלפון',
  HANDLED: 'טופל', // פניות שסומנו לפני הפיצול. לא מוצע לבחירה חדשה
} as const;

/** פניות מטופס "יצירת קשר" באתר */
export default function ContactMessagesPage() {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['contact-messages'], queryFn: () => api.get<ContactMessage[]>('/contact-messages') });
  const [filter, setFilter] = useState('');
  const change = useAction((v: { id: number; status: string }) => api.patch(`/contact-messages/${v.id}`, { status: v.status }), { success: 'הסטטוס עודכן' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const items = q.data.filter((m) => !filter || m.status === filter);

  return (
    <>
      <PageHeader title="יצירת קשר" subtitle="פניות שנשלחו מהטופס באתר" breadcrumbs={[{ label: 'יצירת קשר' }]} />
      <p className="mb-4 max-w-2xl text-sm text-slate-600">
        הפניות מגיעות גם למייל <Ltr>office@hachatzer.org</Ltr>
        <br />
        הטיפול בפניות נעשה מחוץ למערכת, במייל, בטלפון ובכל דרך שנראית לכם לנכון. כאן רק מתועדות הפניות, ואפשר לעדכן כאן גם סטטוסים לצורכי מעקב.
      </p>
      <Select aria-label="סינון לפי סטטוס" value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-3 max-w-xs">
        <option value="">כל הסטטוסים</option>
        {Object.entries(STATUS).filter(([k]) => k !== 'HANDLED' || q.data.some((m) => m.status === k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </Select>
      {!items.length && <Card><EmptyState title={filter ? 'אין פניות בסטטוס הזה' : 'עדיין לא התקבלו פניות'} /></Card>}
      <div className="space-y-3">
        {items.map((m) => (
          <Card key={m.id} className="p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{m.name}</h2>
                <p className="text-slate-500">
                  {fmtDateTime(m.createdAt)}
                  {m.phone ? <> · <Ltr>{m.phone}</Ltr></> : null}
                  {m.email ? <> · <Ltr>{m.email}</Ltr></> : null}
                  {m.handledBy ? ` · עודכן על ידי ${m.handledBy}` : ''}
                </p>
              </div>
              <Select aria-label={`סטטוס הפנייה של ${m.name}`} value={m.status} disabled={readOnly || change.isPending} onChange={(e) => change.mutate({ id: m.id, status: e.target.value })} className="w-60">
                {Object.entries(STATUS).filter(([k]) => k !== 'HANDLED' || m.status === k).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </div>
            <p className="mt-2 whitespace-pre-line break-words text-slate-800">{m.message}</p>
          </Card>
        ))}
      </div>
    </>
  );
}
