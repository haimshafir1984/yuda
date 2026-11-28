import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { Input, Textarea } from '../../components/ui';
import { api } from '../../lib/api';

export type FormKind = 'SURVEY' | 'FEEDBACK';
export type FormStatus = 'DRAFT' | 'OPEN' | 'CLOSED';

export interface FormItem {
  id: number;
  position: number;
  type: string;
  text: string;
  template?: string;
  description: string | null;
  required: boolean;
  options: string[];
  maxRating: number | null;
  showIf: { index: number; value: string } | null;
  bankQuestionId?: number | null;
}
export interface FormDto {
  id: number;
  kind: FormKind;
  name: string;
  intro: string | null;
  status: FormStatus;
  createdByName: string;
  createdAt: string;
  distributedAt: string | null;
  closeDate: string | null;
  token: string | null;
  workshopId: number | null;
  workshopName: string | null;
  responses: number;
  eligible: number | null;
  responsePercent: number | null;
  canSeeResults: boolean;
  items: FormItem[];
}
export interface FormsMeta {
  kinds: Record<FormKind, string>;
  statuses: Record<FormStatus, string>;
  types: Record<string, string>;
  verbalOptions: string[];
  placeholder: string;
  workshops: { id: number; name: string }[];
}
export interface BankQuestion {
  id: number;
  category: string;
  text: string;
  type: string;
  options: string[];
  maxRating: number | null;
  forms: { id: number; name: string; workshopName: string | null }[];
  answers: number;
}

export const useFormsMeta = () => useQuery({ queryKey: ['forms-meta'], queryFn: () => api.get<FormsMeta>('/forms-meta') });
export const statusTone = (s: FormStatus) => (s === 'OPEN' ? 'green' : s === 'DRAFT' ? 'amber' : 'gray') as 'green' | 'amber' | 'gray';
export const isLayout = (type: string) => type === 'HEADING' || type === 'PAGE_BREAK';

export type AnswerValue = string | number | string[] | undefined;

/** קלט לשאלה אחת. משמש בדף הציבורי ובתצוגה המקדימה */
export function QuestionField({ item, value, onChange, error }: { item: FormItem; value: AnswerValue; onChange: (v: AnswerValue) => void; error?: string }) {
  const name = `q-${item.id}`;
  const list = Array.isArray(value) ? value : [];
  const radio = ['RADIO', 'VERBAL'].includes(item.type);
  const numbers = Array.from({ length: item.maxRating ?? 5 }, (_, i) => i + 1);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-900">
        {item.text}
        {item.required && <span className="ms-0.5 text-red-600" aria-hidden> *</span>}
      </legend>
      {item.description && <p className="whitespace-pre-line text-sm text-slate-600">{item.description}</p>}
      {item.type === 'SHORT' && <Input aria-label={item.text} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />}
      {item.type === 'LONG' && <Textarea aria-label={item.text} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />}
      {radio && item.options.map((o) => (
        <label key={o} className="flex items-center gap-2 text-sm">
          <input type="radio" name={name} className="size-4 accent-teal-600" checked={value === o} onChange={() => onChange(o)} /> {o}
        </label>
      ))}
      {item.type === 'CHECKBOX' && item.options.map((o) => (
        <label key={o} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-teal-600" checked={list.includes(o)} onChange={(e) => onChange(e.target.checked ? [...list, o] : list.filter((x) => x !== o))} /> {o}
        </label>
      ))}
      {item.type === 'NUMBER' && (
        <div className="flex flex-wrap gap-1.5">
          {numbers.map((n) => (
            <label key={n} className={`grid size-9 cursor-pointer place-items-center rounded-md border text-sm focus-within:ring-2 focus-within:ring-teal-600 ${value === n ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 bg-white'}`}>
              <input type="radio" name={name} className="sr-only" checked={value === n} onChange={() => onChange(n)} />{n}
            </label>
          ))}
        </div>
      )}
      {item.type === 'STARS' && (
        <div className="flex gap-1">
          {numbers.map((n) => (
            <button key={n} type="button" aria-label={`${n} כוכבים`} aria-pressed={value === n} onClick={() => onChange(n)} className="rounded p-0.5">
              <Star className={`size-7 ${typeof value === 'number' && n <= value ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </fieldset>
  );
}
