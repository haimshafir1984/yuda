import { FileUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, InlineAlert, PageHeader, Select } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan } from '../../lib/auth';

interface Report {
  applied: boolean; rows: number; created: number; alreadyExist: number; removedInFile: number; restored: number; duplicatesInFile: number;
  skipped: { staff: number; minors: number; noName: number; noPhone: number; badPhone: number; unmappedStatus: Record<string, number> };
  fixed: { phoneZeroAdded: number; emailDropped: number; joinDateMissing: number; birthYearInvalid: number };
  warnings: { sharedPhone: number };
  problemRows: number[];
  backup?: string | null;
}
type Choice = '' | 'ACTIVE' | 'INACTIVE';

const MAX_BYTES = 5 * 1024 * 1024;

/** ייבוא רשימת חברים קיימת מקובץ CSV: בדיקה מקדימה, ואישור שכותב אחרי גיבוי */
export default function ImportMembersPage() {
  const canImport = useCan('members', 3);
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [statusMap, setStatusMap] = useState<Record<string, Choice>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [done, setDone] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [restore, setRestore] = useState(false);

  const mapBody = (m: Record<string, Choice>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v)) as Record<string, 'ACTIVE' | 'INACTIVE'>;
  const fail = (e: ApiError) => { setError(e.message); setConfirming(false); };

  const preview = useAction((map: Record<string, Choice>) => api.post<Report>('/members/import/preview', { csv, statusMap: mapBody(map), restoreRemoved: restore }), {
    silentCodes: ['IMPORT_INVALID', 'VALIDATION', 'FILE_TOO_LARGE'], onSuccess: (r) => { setReport(r); setError(''); }, onError: fail,
  });
  const apply = useAction(() => api.post<Report>('/members/import', { csv, statusMap: mapBody(statusMap), restoreRemoved: restore, expectedCreated: report!.created, expectedRestored: report!.restored }), {
    silentCodes: ['IMPORT_INVALID', 'IMPORT_CHANGED', 'VALIDATION', 'FILE_TOO_LARGE'],
    onSuccess: (r) => { setDone(r); setReport(null); setConfirming(false); setError(''); }, onError: fail,
  });

  useEffect(() => { if (report && report.restored !== (restore ? report.removedInFile : 0)) preview.mutate(statusMap); }, [restore]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!canImport) return <InlineAlert tone="amber">ייבוא חברים דורש הרשאת ניהול באזור "חברים".</InlineAlert>;

  const pick = async (file: File | undefined) => {
    setReport(null); setDone(null); setError(''); setStatusMap({}); setRestore(false);
    if (!file) { setCsv(''); setFileName(''); return; }
    if (file.size > MAX_BYTES) { setCsv(''); setFileName(''); setError('הקובץ גדול מ-5MB. יש לפצל אותו'); return; }
    setFileName(file.name);
    setCsv(await file.text());
  };

  const r = report;
  const skippedTotal = r ? r.skipped.staff + r.skipped.minors + r.skipped.noName + r.skipped.noPhone + r.skipped.badPhone + Object.values(r.skipped.unmappedStatus).reduce((a, b) => a + b, 0) : 0;
  const rows: [string, number | undefined, string?][] = r ? [
    ['שורות בקובץ', r.rows],
    ['ייווצרו כרטיסי חבר', r.created],
    ['כבר קיימים (אותו טלפון ושם)', r.alreadyExist],
    ['הוסרו מהמערכת בעבר', r.removedInFile, r.removedInFile ? (r.restored ? 'יוחזרו לכרטיס הקיים' : 'לא ייווצרו מחדש') : undefined],
    ['אותו אדם פעמיים בקובץ (אוחדו)', r.duplicatesInFile],
    ['נדלגו', skippedTotal, `עובדים ${r.skipped.staff}, קטינים ${r.skipped.minors}, בלי שם ${r.skipped.noName}, בלי טלפון ${r.skipped.noPhone}, טלפון לא תקין ${r.skipped.badPhone}`],
    ['טלפון בלי 0 שהושלם', r.fixed.phoneZeroAdded],
    ['מייל נפסל (טעות כתיב)', r.fixed.emailDropped, 'החבר ייכנס בלי מייל'],
    ['בלי תאריך הצטרפות', r.fixed.joinDateMissing, 'נקבע להיום'],
    ['תאריך לידה לא תקין', r.fixed.birthYearInvalid],
    ['חברים שחולקים טלפון', r.warnings.sharedPhone, 'ייכנסו, אבל לא יוכלו להירשם באתר כי הזיהוי הוא לפי טלפון'],
  ] : [];

  return (
    <>
      <PageHeader title="ייבוא חברים מקובץ" subtitle="בדיקה מקדימה, ורק אחריה אישור. לפני הכתיבה נוצר גיבוי של המסד" breadcrumbs={[{ label: 'חברים', to: '/members' }, { label: 'ייבוא מקובץ' }]} />
      <Card className="space-y-4 p-4">
        <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">
          <li>מעלים קובץ CSV שיוצא מהגיליון. מזהים את העמודות לפי הכותרות: סטטוס, שם פרטי, שם משפחה, טלפון, מייל, תאריך לידה, מין, סטטוס משפחתי, ילדים, תאריך הצטרפות. חובה: שם פרטי, שם משפחה וטלפון.</li>
          <li><b>תעודות זהות וטקסטים חופשיים</b> (סיכומי פגישות, הערות) לא נקראים ולא נשמרים. הקובץ עצמו לא נשמר בשרת.</li>
          <li>חברים שכבר קיימים לא נדרסים ולא נמחקים. אפשר להעלות את אותו קובץ שוב בבטחה.</li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" aria-label="בחירת קובץ CSV" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button onClick={() => input.current?.click()}><FileUp className="size-4" aria-hidden /> בחירת קובץ</Button>
          <span className="text-sm text-slate-600" dir="ltr">{fileName || 'לא נבחר קובץ'}</span>
          <Button variant="primary" disabled={!csv} loading={preview.isPending} onClick={() => preview.mutate(statusMap)}>בדיקה מקדימה</Button>
        </div>
        {error && <InlineAlert tone="red">{error}</InlineAlert>}
      </Card>

      {done && (
        <InlineAlert tone="green">
          <span className="block font-medium">הייבוא הושלם: נוצרו {done.created} כרטיסי חבר.</span>
          {done.backup && <span className="block text-sm">גיבוי של המסד לפני הכתיבה: <span dir="ltr">{done.backup}</span></span>}
          <Link to="/members" className="text-teal-700 underline">לרשימת החברים</Link>
        </InlineAlert>
      )}

      {r && (
        <Card className="mt-4">
          <div className="border-b border-slate-200 p-3"><h2 className="font-semibold text-slate-900">תוצאת הבדיקה המקדימה. עוד לא נכתב דבר</h2></div>
          <table className="w-full text-sm">
            <caption className="sr-only">תוצאת הבדיקה המקדימה</caption>
            <tbody className="divide-y divide-slate-100">
              {rows.map(([label, n, note]) => (
                <tr key={label}>
                  <th scope="row" className="p-3 text-start font-medium text-slate-700">{label}</th>
                  <td className="p-3 font-semibold tabular-nums">{n}</td>
                  <td className="p-3 text-slate-500">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {Object.keys(r.skipped.unmappedStatus).length > 0 && (
            <div className="space-y-2 border-t border-slate-200 p-3">
              <h3 className="font-medium text-slate-900">סטטוסים שלא מוכרים</h3>
              <p className="text-sm text-slate-600">ברירת המחדל היא לדלג עליהם. אפשר לבחור לאיזה סטטוס להכניס אותם.</p>
              {Object.entries(r.skipped.unmappedStatus).map(([label, n]) => (
                <div key={label} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="min-w-48">"{label}" <Badge>{n}</Badge></span>
                  <Select aria-label={`סטטוס עבור ${label}`} className="w-44" value={statusMap[label] ?? ''} disabled={preview.isPending}
                    onChange={(e) => { const next = { ...statusMap, [label]: e.target.value as Choice }; setStatusMap(next); preview.mutate(next); }}>
                    <option value="">לדלג על השורות</option>
                    <option value="ACTIVE">להכניס כפעיל</option>
                    <option value="INACTIVE">להכניס כלא פעיל</option>
                  </Select>
                </div>
              ))}
            </div>
          )}

          {r.problemRows.length > 0 && (
            <p className="border-t border-slate-200 p-3 text-sm text-slate-600">
              שורות לבדיקה בקובץ (1 היא שורת הכותרת): <span dir="ltr">{r.problemRows.slice(0, 200).join(', ')}{r.problemRows.length > 200 ? ' ...' : ''}</span>
            </p>
          )}

          {(r.removedInFile > 0 || restore) && (
            <div className="space-y-1 border-t border-slate-200 p-3 text-sm">
              <p className="font-medium text-slate-900">חבר הוסר: {r.removedInFile} חברים מהקובץ הוסרו מהמערכת בעבר</p>
              <p className="text-slate-600">ברירת המחדל: לא מכניסים אותם מחדש. אפשר להחזיר אותם, ואז הכרטיס הקיים חוזר (לא נוצר כרטיס כפול).</p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={restore} disabled={preview.isPending} onChange={(e) => setRestore(e.target.checked)} />
                להחזיר את החברים שהוסרו
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 p-3">
            <Button variant="primary" disabled={r.created === 0 && r.restored === 0} onClick={() => setConfirming(true)}>ייבוא {r.created} חברים{r.restored > 0 ? ` והחזרת ${r.restored}` : ''}</Button>
            {r.created === 0 && r.restored === 0 && <span className="text-sm text-slate-500">אין חברים חדשים לייבא</span>}
          </div>
        </Card>
      )}
      {!r && !done && csv && <div className="mt-4"><EmptyState title="הקובץ נטען" text="לוחצים על 'בדיקה מקדימה' כדי לראות מה ייכנס, בלי לכתוב דבר." /></div>}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(o) => !o && !apply.isPending && setConfirming(false)}
        title={`ייבוא ${r?.created ?? 0} חברים`}
        description="לפני הכתיבה ייווצר גיבוי של מסד הנתונים. אי אפשר למחוק חברים מהמערכת, ולכן כדאי לוודא שזה הקובץ הנכון."
        confirmLabel="ייבוא"
        loading={apply.isPending}
        onConfirm={() => apply.mutate(undefined)}
      />
    </>
  );
}
