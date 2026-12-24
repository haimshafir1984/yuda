import { Download } from 'lucide-react';
import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FileInfo } from '../../components/FileUpload';
import { Badge, Column, DataTable, EmptyState } from '../../components/ui';
import { fmtDate, fmtMoney } from '../../lib/format';

export interface ExpenseLine {
  id: number; month: string; dueDate: string; paidDate: string | null; amount: number | null;
  status: string; statusLabel: string; category: string; categoryLabel: string; subcategoryId: number; subcategoryName: string;
  volunteerAreaId: number | null; volunteerAreaName: string | null; description: string | null;
  seriesId?: number | null; seriesName?: string | null;
  workshopId: number | null; workshopName: string | null; sessionId: number | null;
  cycleId: number | null; cycleName: string | null; cycleSessionId: number | null; cycleKind: string | null;
  memberId: number | null; memberName: string | null; treatmentId: number | null;
  fromTherapistReport: boolean; fromRecurring: boolean; fromOrderId: number | null; needsReview: boolean;
  payeeType: 'VENDOR' | 'MEMBER' | 'STAFF'; vendorId: number | null; payeeName: string; ordererName: string | null;
  bodyId: number | null; bodyName: string | null; method: string | null; payerName: string | null; checkNumber: string | null; notes: string | null; cancelReason: string | null;
  files: FileInfo[];
}

export interface FinanceMeta {
  categories: Record<string, string>; methods: Record<string, string>;
  bodies: { id: number; name: string; active: boolean }[];
  subcategories: { id: number; category: string; groupName: string | null; name: string; active: boolean; system: boolean }[];
  vendors: { id: number; name: string; kind: string }[];
  workshops: { id: number; name: string; sessions: { id: number; date: string }[] }[];
  members: { id: number; name: string }[];
  cycles: { id: number; name: string; cohesionDays: { id: number; name: string }[] }[];
}

export interface Order {
  id: number; kind: string; kindLabel: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; statusLabel: string; paid: boolean;
  ordererName: string; createdAt: string; subcategoryName: string; workshopId: number | null; workshopName: string | null; memberName: string | null;
  vendorId: number | null; vendorName: string | null; newVendor: { name: string; contactName: string | null; phone: string | null } | null;
  businessName: string | null; details: string | null; arrangement: string | null; arrangementEmail: string | null; arrangementNote: string | null;
  approvedByText: string | null; rejectReason: string | null; decidedByName: string | null;
  lines: { sessionDate: string | null; month: string | null; amount: number }[]; total: number; files: FileInfo[];
}

const TONE: Record<string, 'gray' | 'blue' | 'amber' | 'red' | 'green'> = {
  FUTURE: 'gray', AWAITING_PAYMENT: 'blue', AWAITING_CONFIRM: 'amber', INVOICE_PROBLEM: 'red', PAID: 'green', CANCELLED: 'gray',
};
export const StatusBadge = ({ line }: { line: Pick<ExpenseLine, 'status' | 'statusLabel'> }) => <Badge tone={TONE[line.status]}>{line.statusLabel}</Badge>;
export const orderTone = (s: Order['status']) => (s === 'PENDING' ? 'amber' : s === 'APPROVED' ? 'green' : 'red');

export const fmtMonthKey = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

export const FinanceFileLink = ({ file }: { file: FileInfo }) => (
  <a href={`/api/finance/files/${file.id}/download`} className="inline-flex items-center gap-1 text-teal-700 hover:underline"><Download className="size-3.5" aria-hidden /> {file.name}</a>
);

/** טבלת שורות הוצאה: בטבלת התנועות, בכרטסת ספק ובכרטיס פעילות */
export function ExpenseTable({ lines, caption, actions, hide = [], links = true, empty = 'אין שורות הוצאה' }: {
  lines: ExpenseLine[]; caption: string; actions?: (l: ExpenseLine) => ReactNode; hide?: ('payee' | 'workshop')[]; links?: boolean; empty?: string;
}) {
  const columns: (Column<ExpenseLine> | false)[] = [
    { key: 'due', header: 'מועד תשלום', cell: (l) => <span>{fmtDate(l.dueDate)}<span className="block text-xs text-slate-500">שייך ל-{fmtMonthKey(l.month)}</span></span> },
    !hide.includes('payee') && { key: 'payee', header: 'מקבל התשלום', cell: (l) => (links && l.vendorId ? <Link className="text-teal-700 hover:underline" to={`/vendors/${l.vendorId}`}>{l.payeeName}</Link> : l.payeeName) },
    { key: 'cat', header: 'קטגוריה', cell: (l) => <span className="block max-w-48 whitespace-normal">{l.subcategoryName}<span className="block text-xs text-slate-500">{l.categoryLabel}{l.volunteerAreaName ? ` · התנדבות: ${l.volunteerAreaName}` : ''}</span></span> },
    {
      key: 'about', header: 'שיוך ופירוט', cell: (l) => (
        <span className="block max-w-44 whitespace-normal">
          {!hide.includes('workshop') && l.workshopName && <span className="block">{l.workshopName}</span>}
          {l.memberName && <span className="block">{l.memberName}</span>}
          {l.description && <span className="block text-xs text-slate-500">{l.description}</span>}
          {l.fromTherapistReport && <span className="block text-xs text-slate-500">מדוח מטפל</span>}
        </span>
      ),
    },
    { key: 'amount', header: 'סכום', cell: (l) => (l.amount === null ? <Badge tone="amber">חסר סכום</Badge> : fmtMoney(l.amount)) },
    {
      key: 'status', header: 'סטטוס', cell: (l) => (
        <span className="flex flex-col items-start gap-1">
          <StatusBadge line={l} />
          {l.needsReview && <Badge tone="amber">ממתינה למעבר</Badge>}
          {l.paidDate && <span className="text-xs text-slate-500">שולם ב-{fmtDate(l.paidDate)}</span>}
          {l.cancelReason && <span className="text-xs text-slate-500">{l.cancelReason}</span>}
        </span>
      ),
    },
    !!actions && { key: 'actions', header: 'פעולות', cell: (l) => actions!(l) },
  ];
  return <DataTable caption={caption} columns={columns.filter(Boolean) as Column<ExpenseLine>[]} rows={lines} rowKey={(l) => l.id} empty={<EmptyState title={empty} />} />;
}
