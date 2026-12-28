/** ניהול משתמשים ויומן גישה (בהגדרות, במצב אמיתי, למנהל) */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, Pagination, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime } from '../../lib/format';

interface Account { id: number; name: string; email: string | null; phone: string | null; role: string; roles: string[]; roleLabel: string; active: boolean; status: 'DISABLED' | 'READY' | 'PENDING'; locked: boolean; lastLoginAt: string | null }
interface Roles { roles: { role: string; label: string }[] }
const STATUS = { READY: ['פעיל', 'green'], PENDING: ['ממתין להפעלה', 'amber'], DISABLED: ['מושבת', 'gray'] } as const;

function LinkDialog({ link, name, onClose }: { link: string; name: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`קישור הפעלה עבור ${name}`} footer={<><Button variant="primary" onClick={() => void navigator.clipboard.writeText(link)}>העתקה</Button><Button onClick={onClose}>סגירה</Button></>}>
      <div className="space-y-3 text-sm">
        <InlineAlert>הקישור מאפשר להגדיר סיסמה לחשבון. שלחו אותו רק לבעל החשבון, בערוץ שאתם בטוחים בו. הוא תקף 48 שעות, לשימוש אחד, ולא יוצג שוב.</InlineAlert>
        <p dir="ltr" className="select-all break-all rounded-md bg-slate-100 p-2 font-mono text-xs">{link}</p>
      </div>
    </Dialog>
  );
}

/** demo: הדגמה ובדיקות. בלי מייל, קישור הפעלה וסיסמה: רק שם ותפקידים */
export function UsersAdmin({ demo = false }: { demo?: boolean }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/users') });
  const roles = useQuery({ queryKey: ['auth', 'roles'], queryFn: () => api.get<Roles>('/auth/roles') });
  const [creating, setCreating] = useState(false);
  const [link, setLink] = useState<{ link: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<{ user: Account; what: 'reset' | 'disable' } | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const update = useAction((v: { id: number; role?: string; extraRoles?: string[]; active?: boolean }) => api.patch(`/users/${v.id}${demo ? '/quick' : ''}`, { role: v.role, extraRoles: v.extraRoles, active: v.active }), { success: 'המשתמש עודכן', onSuccess: () => { setConfirm(null); setEditing(null); qc.invalidateQueries({ queryKey: ['accounts'] }); } });
  const reissue = useAction((u: Account) => api.post<{ activationLink: string }>(`/users/${u.id}/invite`).then((r) => ({ link: r.activationLink, name: u.name })), { onSuccess: (r) => { setConfirm(null); setLink(r); } });

  const cols: Column<Account>[] = [
    { key: 'n', header: 'שם', cell: (u) => <div><span className="font-medium">{u.name}</span>{u.email && <div className="text-xs text-slate-500"><Ltr>{u.email}</Ltr></div>}</div> },
    { key: 'r', header: 'תפקידים', cell: (u) => (
      <span className="flex flex-wrap items-center gap-1">
        <span>{u.roleLabel}</span>
        {u.id !== me?.user?.id && <Button size="sm" onClick={() => setEditing(u)} aria-label={`שינוי התפקידים של ${u.name}`}>שינוי</Button>}
      </span>
    ) },
    { key: 's', header: 'מצב', cell: (u) => <span className="flex gap-1"><Badge tone={demo ? (u.active ? 'green' : 'gray') : STATUS[u.status][1]}>{demo ? (u.active ? 'פעיל' : 'מושבת') : STATUS[u.status][0]}</Badge>{u.locked && <Badge tone="red">נעול זמנית</Badge>}</span> },
    { key: 'l', header: 'כניסה אחרונה', cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : '—') },
    { key: 'a', header: 'פעולות', cell: (u) => (u.id === me?.user?.id ? <span className="text-xs text-slate-500">המשתמש שלך</span> : (
      <span className="flex gap-2">
        {!demo && <Button size="sm" disabled={!u.active} onClick={() => setConfirm({ user: u, what: 'reset' })}>קישור הפעלה חדש</Button>}
        {u.active ? <Button size="sm" variant="danger" onClick={() => setConfirm({ user: u, what: 'disable' })}>השבתה</Button> : <Button size="sm" onClick={() => update.mutate({ id: u.id, active: true })}>הפעלה מחדש</Button>}
      </span>
    )) },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">משתמשים</h2>
        <Button variant="primary" size="sm" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> משתמש חדש</Button>
      </div>
      {users.isLoading ? <Spinner /> : users.error ? <ErrorBlock error={users.error} onRetry={() => users.refetch()} /> : <DataTable caption="משתמשים" columns={cols} rows={users.data!} rowKey={(u) => u.id} />}
      {creating && <CreateDialog demo={demo} roles={roles.data?.roles ?? []} onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); qc.invalidateQueries({ queryKey: ['accounts'] }); if (r) setLink(r); }} />}
      {editing && <RolesDialog user={editing} roles={roles.data?.roles ?? []} saving={update.isPending} onClose={() => setEditing(null)} onSave={(v) => update.mutate({ id: editing.id, ...v })} />}
      {link && <LinkDialog {...link} onClose={() => setLink(null)} />}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.what === 'reset' ? `איפוס הכניסה של ${confirm.user.name}` : `השבתת ${confirm?.user.name}`}
        description={confirm?.what === 'reset' ? 'הסיסמה והאימות הנוכחיים יבוטלו, וכל המכשירים ינותקו. תקבלו קישור הפעלה חדש.' : 'המשתמש ינותק מיד ולא יוכל להיכנס. הרשומות שלו נשארות.'}
        confirmLabel={confirm?.what === 'reset' ? 'איפוס' : 'השבתה'}
        loading={update.isPending || reissue.isPending}
        onConfirm={() => confirm && (confirm.what === 'reset' ? reissue.mutate(confirm.user) : update.mutate({ id: confirm.user.id, active: false }))}
      />
    </Card>
  );
}

interface RoleChoice { role: string; extraRoles: string[] }

/** תפקיד ראשי, ותפקידים נוספים למי שממלא יותר מאחד */
export function RoleFields({ roles, value, onChange, error }: { roles: Roles['roles']; value: RoleChoice; onChange: (v: RoleChoice) => void; error?: string }) {
  const toggle = (role: string, on: boolean) => onChange({ role: value.role, extraRoles: on ? [...value.extraRoles, role] : value.extraRoles.filter((r) => r !== role) });
  return (
    <>
      <Field label="תפקיד ראשי" required error={error}>
        <Select value={value.role} onChange={(e) => onChange({ role: e.target.value, extraRoles: value.extraRoles.filter((r) => r !== e.target.value) })}>
          <option value="">בחירה...</option>
          {roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
        </Select>
      </Field>
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">תפקידים נוספים (לא חובה)</legend>
        <p className="mb-2 text-xs text-slate-500">מי שיש לו יותר מתפקיד אחד בוחר אחרי הכניסה באיזה תפקיד הוא עכשיו. ההרשאות בכל רגע הן של התפקיד שנבחר בלבד.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {roles.filter((r) => r.role !== value.role).map((r) => <Checkbox key={r.role} label={r.label} checked={value.extraRoles.includes(r.role)} onChange={(on) => toggle(r.role, on)} />)}
        </div>
      </fieldset>
    </>
  );
}

function RolesDialog({ user, roles, saving, onClose, onSave }: { user: Account; roles: Roles['roles']; saving: boolean; onClose: () => void; onSave: (v: RoleChoice) => void }) {
  const [v, setV] = useState<RoleChoice>({ role: user.role, extraRoles: user.roles.filter((r) => r !== user.role) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`התפקידים של ${user.name}`} footer={<><Button variant="primary" loading={saving} disabled={!v.role} onClick={() => onSave(v)}>שמירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <RoleFields roles={roles} value={v} onChange={setV} />
        <InlineAlert tone="amber">שינוי ברשימת התפקידים מנתק את המשתמש, והוא יצטרך להיכנס שוב.</InlineAlert>
      </div>
    </Dialog>
  );
}

function CreateDialog({ demo, roles, onClose, onCreated }: { demo: boolean; roles: Roles['roles']; onClose: () => void; onCreated: (r: { link: string; name: string } | null) => void }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', role: '', extraRoles: [] as string[] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useAction(() => (demo ? api.post<{ activationLink?: string }>('/users/quick', { name: f.name, role: f.role, extraRoles: f.extraRoles }) : api.post<{ activationLink?: string }>('/users', f)), {
    silentCodes: ['VALIDATION', 'USER_EXISTS'],
    onSuccess: (r) => (demo ? onCreated(null) : onCreated({ link: r.activationLink ?? '', name: f.name })),
    onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="משתמש חדש" footer={<><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <Field label="שם מלא" required error={errors.name} hint="משמש לשיוך רשומות, ואי אפשר לשנות אותו אחר כך"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {!demo && <Field label="מייל" required error={errors.email}><Input type="email" ltr value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>}
        {!demo && <Field label="טלפון"><Input type="tel" ltr value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>}
        <RoleFields roles={roles} value={f} onChange={(v) => setF({ ...f, ...v })} error={errors.role} />
        {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
      </div>
    </Dialog>
  );
}

interface LogRow { id: number; at: string; userName: string | null; method: string | null; path: string | null; status: number | null; ip: string | null; event: string | null; detail: string | null }
const EVENTS: Record<string, string> = {
  LOGIN: 'כניסה', LOGIN_RECOVERY_CODE: 'כניסה עם קוד שחזור', LOGIN_FAILED: 'כניסה שנכשלה', LOGOUT: 'התנתקות', USER_CREATED: 'נוצר משתמש', ACTIVATED: 'חשבון הופעל',
  ROLE_CHANGED: 'שונו תפקידים', ROLE_SELECTED: 'נבחר תפקיד', USER_DISABLED: 'משתמש הושבת', USER_ENABLED: 'משתמש הופעל מחדש', INVITE_REISSUED: 'אופסה כניסה', PASSWORD_CHANGED: 'הוחלפה סיסמה',
};

export function AccessLogPanel() {
  const [page, setPage] = useState(1);
  const [onlyDenied, setOnlyDenied] = useState(false);
  const [from, setFrom] = useState('');
  const q = useQuery({ queryKey: ['access-log', page, onlyDenied, from], queryFn: () => api.get<{ total: number; pageSize: number; page: number; items: LogRow[] }>('/access-log', { page, onlyDenied: onlyDenied || undefined, from }) });
  const cols: Column<LogRow>[] = [
    { key: 't', header: 'מתי', cell: (r) => fmtDateTime(r.at) },
    { key: 'u', header: 'מי', cell: (r) => r.userName ?? '—' },
    { key: 'w', header: 'מה', cell: (r) => (r.event ? <span>{EVENTS[r.event] ?? r.event}{r.detail ? `: ${r.detail}` : ''}</span> : <Ltr>{`${r.method} ${r.path}`}</Ltr>) },
    { key: 's', header: 'תוצאה', cell: (r) => (r.status === null ? '—' : <Badge tone={r.status < 400 ? 'green' : 'red'}>{r.status < 400 ? 'הותר' : [401, 403, 429].includes(r.status) ? 'נדחה' : 'שגיאה'} ({r.status})</Badge>) },
    { key: 'i', header: 'כתובת', cell: (r) => <Ltr>{r.ip ?? '—'}</Ltr> },
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">יומן גישה</h2>
        <Field label="מתאריך"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></Field>
        <Checkbox label="רק דחיות וכניסות שנכשלו" checked={onlyDenied} onChange={(v) => { setOnlyDenied(v); setPage(1); }} />
      </div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <DataTable caption="יומן גישה" columns={cols} rows={q.data!.items} rowKey={(r) => r.id} empty={<EmptyState title="אין רשומות" />} />
          <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
