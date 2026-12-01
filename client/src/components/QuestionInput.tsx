import { useState } from 'react';
import type { AnswerInput } from '../lib/types';
import { Field, Textarea } from './ui';

export interface QuestionDef {
  id: number;
  text: string;
  type: 'TEXT' | 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'FILE';
  required: boolean;
  options: { id: number; label: string }[];
}
export interface AnswerValue {
  text: string;
  optionId: number | null;
  optionIds: number[];
  fileId: number | null;
}
export const emptyAnswer = (): AnswerValue => ({ text: '', optionId: null, optionIds: [], fileId: null });

export type UploadAnswerFile = (file: File) => Promise<{ id: number; name: string }>;

export const isMissing = (q: QuestionDef, a: AnswerValue | undefined): boolean =>
  q.required && (q.type === 'FILE' ? !a?.fileId : q.type === 'TEXT' ? !a?.text.trim() : q.type === 'SINGLE_CHOICE' ? !a?.optionId : !a?.optionIds.length);

export const toAnswerInput = (q: QuestionDef, a: AnswerValue | undefined): AnswerInput => ({
  questionId: q.id,
  textValue: a?.text ?? '',
  optionId: a?.optionId ?? null,
  optionIds: a?.optionIds ?? [],
  fileId: a?.fileId ?? null,
});

/** שדה שאלת הרשמה לפי סוגה: טקסט חופשי, כפתורי רדיו או צ'קבוקסים */
function FileAnswer({ q, value, onChange, error, upload }: { q: QuestionDef; value: AnswerValue; onChange: (v: AnswerValue) => void; error?: string; upload?: UploadAnswerFile }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  return (
    <Field label={q.text} required={q.required} error={failed || error} hint={value.fileId ? `צורף: ${value.text}` : 'PDF, JPG או PNG, עד 10MB'}>
      <input
        type="file"
        accept="application/pdf,image/png,image/jpeg"
        disabled={busy || !upload}
        className="block w-full text-sm text-slate-700"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file || !upload) return;
          setBusy(true);
          setFailed('');
          try {
            const saved = await upload(file);
            onChange({ ...emptyAnswer(), text: saved.name, fileId: saved.id });
          } catch (err) {
            onChange(emptyAnswer());
            setFailed(err instanceof Error ? err.message : 'ההעלאה נכשלה');
          } finally {
            setBusy(false);
          }
        }}
      />
      {busy && <span className="text-xs text-slate-500">מעלה...</span>}
    </Field>
  );
}

export default function QuestionInput({ q, value, onChange, error, upload }: { q: QuestionDef; value: AnswerValue | undefined; onChange: (v: AnswerValue) => void; error?: string; upload?: UploadAnswerFile }) {
  const v = value ?? emptyAnswer();
  if (q.type === 'FILE') return <FileAnswer q={q} value={v} onChange={onChange} error={error} upload={upload} />;
  if (q.type === 'TEXT')
    return (
      <Field label={q.text} required={q.required} error={error}>
        <Textarea className="min-h-16" value={v.text} onChange={(e) => onChange({ ...emptyAnswer(), text: e.target.value })} />
      </Field>
    );

  // קבוצת כפתורים: fieldset, כדי שלחיצה על הכותרת לא תסמן אפשרות
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">
        {q.text}
        {q.required && <span className="ms-0.5 text-red-600" aria-hidden> *</span>}
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {q.options.map((o) => (
          <label key={o.id} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            {q.type === 'SINGLE_CHOICE' ? (
              <input type="radio" name={`q-${q.id}`} className="size-4 accent-teal-600" checked={v.optionId === o.id} onChange={() => onChange({ ...emptyAnswer(), optionId: o.id })} />
            ) : (
              <input
                type="checkbox"
                className="size-4 accent-teal-600"
                checked={v.optionIds.includes(o.id)}
                onChange={(e) => onChange({ ...emptyAnswer(), optionIds: e.target.checked ? [...v.optionIds, o.id] : v.optionIds.filter((x) => x !== o.id) })}
              />
            )}
            {o.label}
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </fieldset>
  );
}
