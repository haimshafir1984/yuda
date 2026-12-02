import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, Input, InlineAlert, PageHeader, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';
import FamilySectionNav from './FamilySectionNav';

interface Meeting { id: number; date: string; place: string | null; facilitator: string | null; participants: string | null }
const blank = { date: todayStr(), place: '', facilitator: '', participants: '' };

/**
 * מפגשי הורים חיצוניים: לא מתקיימים אצלנו ולא אנחנו מנחים אותם.
 * מתועדים כאן רק כדי לשייך אליהם הורים שמשתתפים בגישורים (בכרטיס הגישור בוחרים מהרשימה הזאת).
 */
export default function ExternalMeetingsPage() {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['external-parent-meetings'], queryFn: () => api.get<Meeting[]>('/external-parent-meetings') });
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const add = useAction(() => api.post('/external-parent-meetings', f), {
    success: 'מפגש ההורים נוסף', silentCodes: ['VALIDATION'],
    onSuccess: () => { setAdding(false); setF(blank); },
    onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }),
  });
  const cols: Column<Meeting>[] = [
    { key: 'd', header: 'תאריך', cell: (m) => fmtDate(m.date) },
    { key: 'p', header: 'מקום', cell: (m) => m.place ?? '—' },
    { key: 'f', header: 'המנחה', cell: (m) => m.facilitator ?? '—' },
    { key: 'x', header: 'המשתתפים', cell: (m) => m.participants ?? '—' },
  ];

  return (
    <>
      <PageHeader
        title="קשר משפחתי"
        subtitle="מפגשי הורים חיצוניים: מתועדים רק כדי לשייך אליהם הורים שמשתתפים בגישורים"
        breadcrumbs={[{ label: 'קשר משפחתי', to: '/family' }, { label: 'מפגשי הורים חיצוניים' }]}
        actions={<Button variant="primary" disabled={readOnly} onClick={() => { setErrors({}); setF(blank); setAdding(true); }}><Plus className="size-4" aria-hidden /> מפגש חדש</Button>}
      />
      <FamilySectionNav />
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
          <DataTable caption="מפגשי הורים חיצוניים" columns={cols} rows={q.data ?? []} rowKey={(m) => m.id} empty={<EmptyState title="עדיין לא תועדו מפגשים" text="המפגשים האלה מתקיימים מחוץ לחצר. מוסיפים מפגש כדי שאפשר יהיה לבחור אותו בכרטיס גישור." />} />
        )}
      </Card>
      <Dialog open={adding} onOpenChange={(o) => !o && !add.isPending && setAdding(false)} title="מפגש הורים חיצוני חדש"
        footer={<><Button variant="primary" loading={add.isPending} onClick={() => add.mutate(undefined)}>שמירה</Button><Button onClick={() => setAdding(false)} disabled={add.isPending}>ביטול</Button></>}>
        <div className="space-y-3">
          <Field label="תאריך" required error={errors.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="מקום" error={errors.place}><Input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></Field>
          <Field label="המנחה" error={errors.facilitator}><Input value={f.facilitator} onChange={(e) => setF({ ...f, facilitator: e.target.value })} /></Field>
          <Field label="המשתתפים" hint="למשל: אבא של X, אמא של Y" error={errors.participants}><Input value={f.participants} onChange={(e) => setF({ ...f, participants: e.target.value })} /></Field>
          {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
        </div>
      </Dialog>
    </>
  );
}
