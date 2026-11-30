import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileInfo, FileLink, UploadButton } from '../../components/FileUpload';
import { Badge, Card, ErrorBlock, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, fmtDateTime } from '../../lib/format';

const CATEGORY: Record<string, string> = { SIGNED_CONTRACT: 'חוזה חתום', INTAKE_WAIVER: 'כתב ויתור סודיות', SOCIAL_REPORT: 'דוח סוציאלי', PAYMENT_REQUEST: 'דרישת תשלום של מטפל' };

/** מסמכי כרטיס השפ"ח, כולל האינטייק המקושר */
export default function TreatmentDocsTab({ treatmentId, memberId }: { treatmentId: number; memberId: number }) {
  const { readOnly } = useEditState();
  const qc = useQueryClient();
  const files = useQuery({ queryKey: ['treatment-files', treatmentId], queryFn: () => api.get<FileInfo[]>(`/treatments/${treatmentId}/files`) });
  const intakes = useQuery({ queryKey: ['treatment-intakes', memberId], queryFn: () => api.get<{ items: { id: number; date: string; treatmentId: number | null }[] }>('/treatment-intakes', { memberId }) });
  if (files.isLoading) return <Spinner />;
  if (files.error || !files.data) return <ErrorBlock error={files.error} onRetry={() => files.refetch()} />;
  const intake = intakes.data?.items.find((i) => i.treatmentId === treatmentId);
  return (
    <div className="space-y-3">
      <Card className="p-4 text-sm">
        {intake ? <p>אינטייק מקושר: <Link className="text-teal-700 underline" to={`/treatments/intakes/${intake.id}`}>אינטייק מ-{fmtDate(intake.date)}</Link></p> : <p className="text-slate-500">לכרטיס זה לא מקושר אינטייק.</p>}
      </Card>
      <Card className="space-y-3 p-4 text-sm">
        <h2 className="text-base font-semibold">מסמכים</h2>
        <p><Link className="text-teal-700 underline" to={`/treatments/${treatmentId}/contract`}>הסכם טיפול להדפסה</Link></p>
        {!files.data.length && <p className="text-slate-500">עדיין לא הועלו מסמכים.</p>}
        <ul className="divide-y divide-slate-100">
          {files.data.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 py-2">
              <Badge>{CATEGORY[f.category] ?? f.category}</Badge>
              <FileLink id={f.id} name={f.name} />
              <span className="text-slate-500">{fmtDateTime(f.createdAt)}{f.uploadedBy ? ` · ${f.uploadedBy}` : ''}</span>
            </li>
          ))}
        </ul>
        <UploadButton path={`/treatments/${treatmentId}/files?category=SOCIAL_REPORT`} label="צירוף דוח סוציאלי" disabled={readOnly} onDone={() => void qc.invalidateQueries({ queryKey: ['treatment-files', treatmentId] })} />
      </Card>
    </div>
  );
}
