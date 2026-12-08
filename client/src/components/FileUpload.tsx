import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { ApiError } from '../lib/api';

export interface FileInfo { id: number; category: string; name: string; size: number; createdAt: string; uploadedBy: string | null }

/** העלאת קובץ: גוף הבקשה הוא הקובץ עצמו. path הוא נתיב ה-API בלי /api */
export async function uploadFile<T>(path: string, file: File, headers: Record<string, string> = {}): Promise<T> {
  if (file.size > 10 * 1024 * 1024) throw new ApiError(413, 'FILE_TOO_LARGE', 'הקובץ גדול מ-10MB');
  const url = `/api${path}${path.includes('?') ? '&' : '?'}name=${encodeURIComponent(file.name)}`;
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...headers }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'ההעלאה נכשלה');
  return data as T;
}

export function UploadButton<T>({ path, label, onDone, disabled, accept = 'application/pdf,image/png,image/jpeg' }: { path: string; label: string; onDone: (result: T) => void; disabled?: boolean; accept?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" disabled={disabled || busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400">
        <Upload className="size-4" aria-hidden /> {busy ? 'מעלה...' : label}
      </button>
      <input
        ref={input} type="file" className="sr-only" tabIndex={-1} aria-label={label} accept={accept}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          setError('');
          try { onDone(await uploadFile<T>(path, file)); }
          catch (err) { setError(err instanceof ApiError ? err.message : 'ההעלאה נכשלה'); }
          finally { setBusy(false); }
        }}
      />
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </span>
  );
}

export const FileLink = ({ id, name }: { id: number; name: string }) => (
  <a href={`/api/files/${id}/download`} className="inline-flex items-center gap-1 text-teal-700 hover:underline"><Download className="size-3.5" aria-hidden /> {name}</a>
);
