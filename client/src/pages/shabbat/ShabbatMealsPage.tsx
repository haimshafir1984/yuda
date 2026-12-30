import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';
import { MealDetail, MealSummary, mealStatusLabel } from './shabbat';
import { RemovedList } from '../../components/Removed';

/** סעודות שבת: סוג אירוע נפרד. רשימת הסעודות והקמת סעודה חדשה */
export default function ShabbatMealsPage() {
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const [creating, setCreating] = useState(false);
  const [date, setDate] = useState(todayStr());
  const [text, setText] = useState('');
  const [days, setDays] = useState('2');
  const [editingDefault, setEditingDefault] = useState(false);
  const [defaultText, setDefaultText] = useState('');
  const list = useQuery({ queryKey: ['shabbat-meals'], queryFn: () => api.get<MealSummary[]>('/shabbat-meals') });
  const meta = useQuery({ queryKey: ['shabbat-meta'], queryFn: () => api.get<{ defaultText: string; defaultResponseDays: number }>('/shabbat-meals/meta') });
  const create = useAction(
    () => api.post<MealDetail>('/shabbat-meals', { date, invitationText: text.trim() && text.trim() !== meta.data?.defaultText ? text.trim() : null, responseDays: Number(days) }),
    { success: 'הסעודה נוצרה', onSuccess: (m) => { setCreating(false); nav(`/shabbat-meals/${m.id}`); } },
  );

  const saveDefault = useAction(() => api.put('/shabbat-meals/meta', { defaultText }), { success: 'נוסח ברירת המחדל נשמר', onSuccess: () => { setEditingDefault(false); void meta.refetch(); } });
  const openDefault = () => { setDefaultText(meta.data?.defaultText ?? ''); setEditingDefault(true); };
  const openCreate = () => {
    setDate(todayStr());
    setText(meta.data?.defaultText ?? '');
    setDays(String(meta.data?.defaultResponseDays ?? 2));
    setCreating(true);
  };

  const columns: Column<MealSummary>[] = [
    { key: 'date', header: 'תאריך', cell: (m) => <span className="font-medium">{fmtDate(m.date)}</span> },
    { key: 'status', header: 'סטטוס', cell: (m) => <Badge tone={mealStatusLabel[m.status].tone}>{mealStatusLabel[m.status].text}</Badge> },
    { key: 'invited', header: 'מוזמנים', cell: (m) => m.invited },
    { key: 'confirmed', header: 'אישרו', cell: (m) => m.confirmed },
    { key: 'pending', header: 'ממתינים לתשובה', cell: (m) => m.pending },
    { key: 'declined', header: 'לא יגיעו', cell: (m) => m.declined },
    { key: 'ignored', header: 'לא ענו', cell: (m) => m.ignored },
    { key: 'attended', header: 'השתתפו', cell: (m) => (m.status === 'HELD' ? m.attended : '—') },
  ];

  return (
    <>
      <PageHeader
        title="סעודות שבת"
        subtitle="סוג אירוע נפרד: הזמנות בגלים, אישור בקישור אישי, ורשימה סופית של מי שאישר."
        breadcrumbs={[{ label: 'סעודות שבת' }]}
        actions={<><Button disabled={!canEdit || !meta.data} onClick={openDefault}>נוסח ברירת מחדל להזמנה</Button><Button variant="primary" disabled={!canEdit || !meta.data} onClick={openCreate}><Plus className="size-4" aria-hidden /> סעודה חדשה</Button></>}
      />
      <Card>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBlock error={list.error} onRetry={() => list.refetch()} /> : (
          <DataTable
            caption="רשימת סעודות שבת" columns={columns} rows={list.data ?? []} rowKey={(m) => m.id} onRowClick={(m) => nav(`/shabbat-meals/${m.id}`)}
            empty={<EmptyState title="עוד לא נוצרו סעודות שבת" text="לחצו על ״סעודה חדשה״ כדי להתחיל." />}
          />
        )}
      </Card>
      <RemovedList kind="shabbat" />
      <Dialog
        open={editingDefault} onOpenChange={setEditingDefault} title="נוסח ברירת מחדל להזמנה" wide
        description="הנוסח שמוצג בכל סעודה חדשה. בכל סעודה אפשר לשנות אותו, ושינוי כאן לא משנה הזמנות שכבר נשלחו."
        footer={<><Button onClick={() => setEditingDefault(false)}>ביטול</Button><Button variant="primary" disabled={!defaultText.trim()} loading={saveDefault.isPending} onClick={() => saveDefault.mutate(undefined)}>שמירה</Button></>}
      >
        <Field label="נוסח ההזמנה" hint="המשתנים {{שם}}, {{תאריך}}, {{ימים לאישור}} ו-{{קישור}} מוחלפים בעת השליחה."><Textarea rows={5} value={defaultText} onChange={(e) => setDefaultText(e.target.value)} /></Field>
      </Dialog>
      <Dialog
        open={creating} onOpenChange={setCreating} title="סעודת שבת חדשה" wide
        description="אחרי היצירה בוחרים את המוזמנים ושולחים הזמנות. אפשר להזמין בכמה גלים."
        footer={<><Button onClick={() => setCreating(false)}>ביטול</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירה</Button></>}
      >
        <div className="space-y-3">
          <Field label="תאריך" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="max-w-48" /></Field>
          <Field label="נוסח ההזמנה" hint="אפשר לערוך. המשתנים {{שם}}, {{תאריך}} ו-{{קישור}} מוחלפים בעת השליחה."><Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Field label="תוך כמה ימים צריך לאשר" hint="הזמנה שלא נענתה בזמן פגה, ואי אפשר לאשר אותה."><Input type="number" min={1} max={14} value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32" /></Field>
        </div>
      </Dialog>
    </>
  );
}
