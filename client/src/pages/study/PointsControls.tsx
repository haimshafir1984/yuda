import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Dialog, Field, InlineAlert, Input, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface Settings { launchStart: string | null; launchEnd: string | null; resetDay: string | null }

function SettingsForm({ initial, onClose }: { initial: Settings; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ launchStart: initial.launchStart ?? '', launchEnd: initial.launchEnd ?? '', day: initial.resetDay?.slice(3) ?? '', month: initial.resetDay?.slice(0, 2) ?? '' });
  const [error, setError] = useState('');
  const save = useAction(
    () => api.put('/study/points/settings', {
      launchStart: v.launchStart || null, launchEnd: v.launchEnd || null,
      resetDay: v.day && v.month ? `${v.month.padStart(2, '0')}-${v.day.padStart(2, '0')}` : null,
    }),
    { success: 'נשמר', silentCodes: ['VALIDATION'], onError: (e: ApiError) => e.code === 'VALIDATION' && setError(Object.values(e.fields)[0] ?? e.message), onSuccess: () => { qc.invalidateQueries({ queryKey: ['study'] }); onClose(); } },
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="תחילת תקופת ההשקה"><Input type="date" value={v.launchStart} onChange={(e) => setV({ ...v, launchStart: e.target.value })} /></Field>
        <Field label="סוף תקופת ההשקה"><Input type="date" value={v.launchEnd} onChange={(e) => setV({ ...v, launchEnd: e.target.value })} /></Field>
        <Field label="איפוס נקודות: יום"><Input type="number" min={1} max={31} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} /></Field>
        <Field label="איפוס נקודות: חודש"><Input type="number" min={1} max={12} value={v.month} onChange={(e) => setV({ ...v, month: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-slate-500">מי שמגיש מועמדות בתקופת ההשקה ומתקבל, מקבל 50 נקודות, פעם אחת בחיים. בלי תאריך איפוס הנקודות לא מתאפסות.</p>
      {error && <InlineAlert tone="red">{error}</InlineAlert>}
      <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
    </div>
  );
}

/** הגדרות נקודות וכפתור "שלח תזכורת" */
export default function PointsControls() {
  const [open, setOpen] = useState<'settings' | 'remind' | null>(null);
  const settings = useQuery({ queryKey: ['study', 'points-settings'], queryFn: () => api.get<Settings>('/study/points/settings'), enabled: open === 'settings' });
  const remind = useAction((kind: 'NONE' | 'ONE') => api.post<{ sent: number }>('/study/club/remind', { kind }), {
    success: (r: { sent: number }) => `נשלחו ${r.sent} תזכורות`, onSuccess: () => setOpen(null),
  });
  return (
    <>
      <Button onClick={() => setOpen('remind')}>שלח תזכורת</Button>
      <Button onClick={() => setOpen('settings')}>הגדרות נקודות</Button>
      {open === 'remind' && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} title="תזכורת לחברי המועדון" footer={<Button onClick={() => setOpen(null)}>סגירה</Button>}>
          <div className="flex flex-col gap-2">
            <Button disabled={remind.isPending} onClick={() => remind.mutate('NONE')}>לחברים שלא השתתפו בשום סדרה השנה</Button>
            <Button disabled={remind.isPending} onClick={() => remind.mutate('ONE')}>לחברים שהשתתפו רק בסדרה אחת השנה</Button>
          </div>
        </Dialog>
      )}
      {open === 'settings' && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} title="הגדרות נקודות" footer={<Button onClick={() => setOpen(null)}>סגירה</Button>}>
          {settings.data ? <SettingsForm initial={settings.data} onClose={() => setOpen(null)} /> : <Spinner />}
        </Dialog>
      )}
    </>
  );
}
