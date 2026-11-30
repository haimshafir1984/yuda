import { ReactNode } from 'react';
import { FileInfo } from '../../components/FileUpload';
import { Badge, Card } from '../../components/ui';
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format';
import { FinanceFileLink, Order, fmtMonthKey, orderTone } from './financeShared';

/** הזמנה אחת: ב"ההוצאות שהזמנתי" ואצל מנהלת הכספים */
export function OrderCard({ order: o, actions, forFinance }: { order: Order; actions?: ReactNode; forFinance?: boolean }) {
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-slate-900">{o.kindLabel} · {fmtMoney(o.total)}</p>
          <p className="text-slate-500">{fmtDateTime(o.createdAt)}{forFinance ? ` · ${o.ordererName}` : ''}</p>
        </div>
        <span className="flex gap-1">
          <Badge tone={orderTone(o.status)}>{o.statusLabel}</Badge>
          {o.status === 'APPROVED' && <Badge tone={o.paid ? 'green' : 'gray'}>{o.paid ? 'שולם' : 'טרם שולם'}</Badge>}
        </span>
      </div>
      <p className="flex flex-wrap gap-x-4">
        <span>סוג: {o.subcategoryName}</span>
        {o.workshopName && <span>פעילות: {o.workshopName}</span>}
        {o.memberName && <span>חבר: {o.memberName}</span>}
        {o.vendorName && <span>ספק: {o.vendorName}</span>}
        {o.newVendor && <span>ספק חדש: {o.newVendor.name}</span>}
        {o.businessName && <span>עסק: {o.businessName}</span>}
      </p>
      {o.lines.length > 1 && (
        <ul className="text-slate-600">
          {o.lines.map((l, i) => <li key={i}>{l.sessionDate ? `מפגש ${fmtDate(l.sessionDate)}` : l.month ? `חודש ${fmtMonthKey(l.month)}` : ''}: {fmtMoney(l.amount)}</li>)}
        </ul>
      )}
      {o.details && <p className="whitespace-pre-line">{o.details}</p>}
      {o.arrangement === 'VENDOR_WILL_SEND' && <p className="text-slate-600">הספק ישלח חשבונית. מייל: {o.arrangementEmail}</p>}
      {o.arrangementNote && <p className="text-slate-600">הסדר תשלום: {o.arrangementNote}</p>}
      {o.approvedByText && <p className="text-slate-600">מי אישר, לפי המזמין: {o.approvedByText}</p>}
      {forFinance && o.files.length > 0 && <ul>{o.files.map((f: FileInfo) => <li key={f.id}><FinanceFileLink file={f} /></li>)}</ul>}
      {!forFinance && o.files.length > 0 && <p className="text-slate-600">צורפו {o.files.length} קבצים</p>}
      {o.rejectReason && <p className="font-medium text-red-700">הסיבה: {o.rejectReason}</p>}
      {actions && <div className="flex gap-2 pt-1">{actions}</div>}
    </Card>
  );
}
