import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Button, InlineAlert } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import type { ReminderRequest } from './types';

/** רשימת מי שביקשו באתר תזכורת: שם ותאריך הבקשה */
export function ReminderList({ requests }: { requests: ReminderRequest[] }) {
  return (
    <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
      {requests.map((r) => (
        <li key={r.id}><Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.fullName}</Link> · ביקש/ה ב-{fmtDate(r.requestedAt)}</li>
      ))}
    </ul>
  );
}

export function useSendReminders(cycleId: number | null, onSuccess?: () => void) {
  return useAction(() => api.post<{ sent: number }>(`/scholarships/cycles/${cycleId}/send-reminders`), { success: 'התזכורות נשלחו', onSuccess });
}

export const missingLinkText = 'לא הוגדר במחזור לינק לדף השיווק, ולכן התזכורת תישלח בלי קישור. אפשר להוסיף אותו בפרטי המחזור.';

/** ההודעה "X חברים ביקשו תזכורות". עם cycle מוצג גם כפתור שליחה (כשהרישום למחזור פתוח) */
export function ReminderNotice({ requests, cycle, showEmpty }: { requests: ReminderRequest[]; cycle?: { id: number; marketingUrl: string | null }; showEmpty?: boolean }) {
  const [open, setOpen] = useState(false);
  const send = useSendReminders(cycle?.id ?? null);
  if (!requests.length) return showEmpty ? <InlineAlert tone="blue">אף חבר עוד לא ביקש תזכורת להרשמה למחזור הבא.</InlineAlert> : null;
  return (
    <InlineAlert tone="blue">
      <strong>{requests.length === 1 ? 'חבר אחד ביקש תזכורת' : `${requests.length} חברים ביקשו תזכורות`} להרשמה למחזור הבא</strong>
      <button type="button" className="ms-3 text-teal-700 hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'הסתרת הרשימה' : 'הצגת הרשימה'}</button>
      {open && <div className="mt-2"><ReminderList requests={requests} /></div>}
      {cycle && (
        <div className="mt-2 space-y-1">
          {!cycle.marketingUrl && <p>{missingLinkText}</p>}
          <Button size="sm" variant="primary" loading={send.isPending} onClick={() => send.mutate(undefined)}>שלח תזכורת לכולם</Button>
        </div>
      )}
    </InlineAlert>
  );
}
