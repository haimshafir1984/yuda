import { useRef } from 'react';
import { Button, Textarea } from '../../components/ui';

/** עורך פשוט: כותרות, הדגשות ורשימות בסימון Markdown, עם תצוגה מקדימה */
export default function RichTextField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const wrap = (before: string, after = '') => {
    const el = ref.current?.querySelector('textarea');
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? value.length;
    const lead = !after && from > 0 && value[from - 1] !== '\n' ? '\n' : '';
    onChange(value.slice(0, from) + lead + before + value.slice(from, to) + after + value.slice(to));
    el?.focus();
  };
  return (
    <div ref={ref}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <Button size="sm" variant="ghost" type="button" onClick={() => wrap('## ')}>כותרת</Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => wrap('**', '**')}>הדגשה</Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => wrap('- ')}>רשימה</Button>
      </div>
      <Textarea aria-label={label} className="min-h-32" maxLength={8000} value={value} onChange={(e) => onChange(e.target.value)} />
      {value.trim() && (
        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="mb-1 text-xs text-slate-500">תצוגה מקדימה</p>
          <Preview text={value} />
        </div>
      )}
    </div>
  );
}

const bold = (line: string) => line.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

function Preview({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => {
        if (line.startsWith('## ')) return <p key={i} className="mt-2 text-base font-bold">{bold(line.slice(3))}</p>;
        if (line.startsWith('- ')) return <p key={i} className="ps-4">• {bold(line.slice(2))}</p>;
        return <p key={i} className="min-h-3">{bold(line)}</p>;
      })}
    </>
  );
}
