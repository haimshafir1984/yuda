import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, EmptyState, ErrorBlock, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { ApproveDialog, ExpenseEditor, PayDialog, ReasonDialog } from './ExpenseDialogs';
import { ExpenseLine, ExpenseTable, FinanceMeta, Order } from './financeShared';
import { RecurringTab, SettingsTab } from './FinanceSettings';
import { OrderCard } from './OrderCards';

interface Todo { pendingOrders: number; invoiceProblems: ExpenseLine[]; toConfirm: ExpenseLine[]; toReview: ExpenseLine[]; missingAmount: ExpenseLine[]; incomeToConfirm: { id: number; title: string; date: string; amount: number }[]; count: number }
type Action = { type: 'edit' | 'pay' | 'cancel'; line: ExpenseLine } | { type: 'new' } | null;

const STATUSES: [string, string][] = [
  ['FUTURE', 'עתידית'], ['AWAITING_PAYMENT', 'ממתינה לתשלום'], ['INVOICE_PROBLEM', 'בעיית חשבונית'], ['AWAITING_CONFIRM', 'ממתינה לאישור שבוצע תשלום'], ['PAID', 'שולם'], ['CANCELLED', 'בוטלה'],
];

export default function FinancePage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'lines';
  const meta = useQuery({ queryKey: ['finance-meta'], queryFn: () => api.get<FinanceMeta>('/finance/meta') });
  const todo = useQuery({ queryKey: ['finance-todo'], queryFn: () => api.get<Todo>('/finance/todo') });
  const [action, setAction] = useState<Action>(null);
  const reviewed = useAction((id: number) => api.post(`/finance/expenses/${id}/reviewed`), { success: 'השורה אושרה' });
  const unpay = useAction((id: number) => api.post(`/finance/expenses/${id}/unpay`), { success: 'הסימון בוטל' });
  if (meta.isLoading) return <Spinner />;
  if (meta.error || !meta.data) return <ErrorBlock error={meta.error} onRetry={() => meta.refetch()} />;
  const waiting = todo.data?.count ?? 0;

  const rowActions = (l: ExpenseLine) => {
    if (l.status === 'CANCELLED') return null;
    if (l.status === 'PAID') return l.fromTherapistReport ? null : <Button size="sm" loading={unpay.isPending && unpay.variables === l.id} onClick={() => unpay.mutate(l.id)}>ביטול סימון שולם</Button>;
    return (
      <span className="flex w-32 flex-col items-stretch gap-1">
        {l.needsReview && <Button size="sm" variant="primary" onClick={() => reviewed.mutate(l.id)}>אישור השורה</Button>}
        <Button size="sm" onClick={() => setAction({ type: 'pay', line: l })}>שולם</Button>
        <Button size="sm" onClick={() => setAction({ type: 'edit', line: l })}>עריכה וחשבונית</Button>
        {!l.fromTherapistReport && <Button size="sm" variant="ghost" onClick={() => setAction({ type: 'cancel', line: l })}>ביטול שורה</Button>}
      </span>
    );
  };

  return (
    <>
      <PageHeader title="כספים" subtitle="תנועות ההוצאה. ההכנסות במסך נפרד. ריכוזים, שכר, תקציב ותזרים עוד לא נבנו." breadcrumbs={[{ label: 'כספים' }]}
        actions={<Button variant="primary" onClick={() => setAction({ type: 'new' })}><Plus className="size-4" aria-hidden /> הוצאה חדשה</Button>} />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList tabs={[{ value: 'lines', label: 'תנועות (הוצאות)' }, { value: 'todo', label: waiting ? `לטיפול (${waiting})` : 'לטיפול' }, { value: 'recurring', label: 'הוצאות קבועות' }, { value: 'settings', label: 'הגדרות' }]} />
        <TabsContent value="lines"><Lines meta={meta.data} actions={rowActions} /></TabsContent>
        <TabsContent value="todo">
          {todo.isLoading ? <Spinner /> : todo.error || !todo.data ? <ErrorBlock error={todo.error} onRetry={() => todo.refetch()} /> : <TodoTab todo={todo.data} meta={meta.data} actions={rowActions} />}
        </TabsContent>
        <TabsContent value="recurring"><RecurringTab meta={meta.data} /></TabsContent>
        <TabsContent value="settings"><SettingsTab meta={meta.data} /></TabsContent>
      </Tabs>
      {action?.type === 'new' && <ExpenseEditor meta={meta.data} current={null} onClose={() => setAction(null)} />}
      {action?.type === 'edit' && <ExpenseEditor meta={meta.data} current={action.line} onClose={() => setAction(null)} />}
      {action?.type === 'pay' && <PayDialog meta={meta.data} line={action.line} onClose={() => setAction(null)} />}
      {action?.type === 'cancel' && (
        <ReasonDialog title="ביטול שורת הוצאה" description={`${action.line.payeeName}, ${fmtMoney(action.line.amount)}. השורה נשמרת ומסומנת כבוטלה.`} url={`/finance/expenses/${action.line.id}/cancel`} confirm="ביטול השורה" onClose={() => setAction(null)} />
      )}
    </>
  );
}

function Lines({ meta, actions }: { meta: FinanceMeta; actions: (l: ExpenseLine) => React.ReactNode }) {
  const [f, setF] = useState({ q: '', status: '', category: '', bodyId: '', from: '', to: '', sort: '' });
  const q = useQuery({ queryKey: ['finance-expenses', f], queryFn: () => api.get<{ items: ExpenseLine[]; total: number }>('/finance/expenses', f), placeholderData: (p) => p });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Card>
      <div className="grid gap-2 border-b border-slate-200 p-3 md:grid-cols-4">
        <Input type="search" aria-label="חיפוש" placeholder="חיפוש לפי מקבל, פעילות או פירוט" value={f.q} onChange={(e) => set('q', e.target.value)} />
        <Select aria-label="סטטוס" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">כל הסטטוסים (בלי בוטלו)</option>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select aria-label="קטגוריה" value={f.category} onChange={(e) => set('category', e.target.value)}><option value="">כל הקטגוריות</option>{Object.entries(meta.categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select aria-label="גוף פיננסי" value={f.bodyId} onChange={(e) => set('bodyId', e.target.value)}><option value="">כל הגופים</option>{meta.bodies.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <label className="flex items-center gap-2 text-sm text-slate-600">מתאריך<Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm text-slate-600">עד תאריך<Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></label>
        <Select aria-label="מיון" value={f.sort} onChange={(e) => set('sort', e.target.value)}><option value="">מיון לפי מועד תשלום</option><option value="month">מיון לפי חודש השיוך</option></Select>
        <p className="flex items-center text-sm font-semibold text-slate-900">סה״כ בתצוגה: {fmtMoney(q.data?.total ?? 0)}</p>
      </div>
      {q.isLoading ? <Spinner /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <ExpenseTable caption="תנועות" lines={q.data.items} actions={actions} />}
    </Card>
  );
}

function TodoTab({ todo, meta, actions }: { todo: Todo; meta: FinanceMeta; actions: (l: ExpenseLine) => React.ReactNode }) {
  const orders = useQuery({ queryKey: ['finance-orders', 'PENDING'], queryFn: () => api.get<Order[]>('/finance/orders', { status: 'PENDING' }) });
  const [decision, setDecision] = useState<{ type: 'approve' | 'reject'; order: Order } | null>(null);
  const sections: [string, ExpenseLine[]][] = [
    ['תשלומים בלי חשבונית', todo.invoiceProblems], ['ממתינות לאישור שבוצע תשלום', todo.toConfirm],
    ['שורות קבועות שממתינות למעבר ולאישור', todo.toReview], ['שורות בלי סכום', todo.missingAmount],
  ];
  if (!todo.count) return <Card><EmptyState title="אין דברים שממתינים לטיפול" /></Card>;
  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">הזמנות שממתינות לאישור <Badge tone={todo.pendingOrders ? 'red' : 'gray'}>{todo.pendingOrders}</Badge></h2>
        {orders.error && <ErrorBlock error={orders.error} onRetry={() => orders.refetch()} />}
        {orders.data?.map((o) => (
          <OrderCard key={o.id} order={o} forFinance actions={<>
            <Button size="sm" variant="primary" onClick={() => setDecision({ type: 'approve', order: o })}>אישור</Button>
            <Button size="sm" onClick={() => setDecision({ type: 'reject', order: o })}>לא מאשרים</Button>
          </>} />
        ))}
      </section>
      {sections.filter(([, lines]) => lines.length).map(([title, lines]) => (
        <Card key={title}>
          <h2 className="flex items-center gap-2 border-b border-slate-200 p-3 font-semibold text-slate-900">{title} <Badge tone="red">{lines.length}</Badge></h2>
          <ExpenseTable caption={title} lines={lines} actions={actions} />
        </Card>
      ))}
      {todo.invoiceProblems.length > 0 && <InlineAlert tone="blue">אין עדיין איסוף חשבוניות מהמייל ושליחת תזכורת לספקים. מצרפים את החשבונית ידנית בשורה.</InlineAlert>}
      {todo.incomeToConfirm.length > 0 && (
        <Card className="p-3">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900">הכנסות שממתינות לאישור שהתקבלו <Badge tone="red">{todo.incomeToConfirm.length}</Badge></h2>
          <ul className="mt-2 space-y-1 text-sm">
            {todo.incomeToConfirm.map((i) => <li key={i.id}><Link className="text-teal-700 hover:underline" to="/income">{i.title}: {fmtMoney(i.amount)}, {fmtDate(i.date)}</Link></li>)}
          </ul>
        </Card>
      )}
      {decision?.type === 'approve' && <ApproveDialog meta={meta} order={decision.order} onClose={() => setDecision(null)} />}
      {decision?.type === 'reject' && <ReasonDialog title="ההזמנה לא מאושרת" description="הסיבה נשלחת למזמין ומופיעה אצלו." url={`/finance/orders/${decision.order.id}/reject`} confirm="שליחת הסיבה" onClose={() => setDecision(null)} />}
    </div>
  );
}
