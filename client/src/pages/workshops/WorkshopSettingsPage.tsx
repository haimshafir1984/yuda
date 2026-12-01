import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Card, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';

interface Data { labels: Record<string, string>; defaults: Record<string, string>; values: Record<string, string> }

/** הגדרות כלליות לסדנאות ואירועים: שעת התזכורת ונוסחי ברירת המחדל */
export default function WorkshopSettingsPage() {
  const q = useQuery({ queryKey: ['workshop-settings'], queryFn: () => api.get<Data>('/workshop-settings') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return <Form key={JSON.stringify(q.data.values)} data={q.data} />;
}

function Form({ data }: { data: Data }) {
  const manage = useCan('workshops', 3);
  const [values, setValues] = useState(data.values);
  const save = useAction(() => api.put('/workshop-settings', values), { success: 'ההגדרות נשמרו' });
  return (
    <>
      <PageHeader title="הגדרות סדנאות ואירועים" subtitle="ברירות מחדל לכל הפעילויות. נוסח שהוגדר לפעילות מסוימת גובר עליהן. שדה ריק חוזר לנוסח של המערכת." breadcrumbs={[{ label: 'סדנאות ואירועים', to: '/workshops' }, { label: 'הגדרות' }]} />
      {!manage && <InlineAlert tone="blue">שינוי ההגדרות דורש הרשאת ניהול.</InlineAlert>}
      <Card className="max-w-3xl space-y-4 p-4">
        {Object.entries(data.labels).map(([k, label]) => (
          <Field key={k} label={label}>
            {k === 'reminderTime' || k === 'dayBeforeReminderTime'
              ? <Input type="time" className="!w-36" disabled={!manage} value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value || data.defaults[k] })} />
              : <Textarea className="!min-h-16" disabled={!manage} value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />}
          </Field>
        ))}
        <p className="text-xs text-slate-500">את נוסחי המיילים והתזכורות עצמם עורכים בהגדרות המערכת, בחלק של תבניות ההודעה.</p>
        <Button variant="primary" disabled={!manage} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
      </Card>
    </>
  );
}
