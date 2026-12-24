import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import type { Member, MemberRow, Paged } from '../lib/types';
import { Button, Input, Spinner } from './ui';

export interface PickedMember { id: number; name: string }

/**
 * בחירת חבר קיים בלבד (לא יוצרים חבר חדש מתוך טפסי השירות). presetId: חבר שנבחר מראש מכרטיס החבר.
 * selectable: לבחירה להשתתפות בפעילות, ואז רק חברים פעילים. בטפסי שירות סוציאלי ותלונות בוחרים מכולם
 */
export default function MemberPicker({ value, onChange, presetId, error, selectable, label = 'חבר' }: { label?: string; value: PickedMember | null; onChange: (m: PickedMember | null) => void; presetId?: number | null; error?: string; selectable?: boolean }) {
  const [search, setSearch] = useState('');
  const [openList, setOpenList] = useState(false);
  const dq = useDebounced(search);

  useQuery({
    queryKey: ['member', presetId],
    queryFn: async () => {
      const m = await api.get<Member>(`/members/${presetId}`);
      onChange({ id: m.id, name: m.fullName });
      return m;
    },
    enabled: !!presetId && !value,
  });
  const results = useQuery({ queryKey: ['members', 'picker', dq, !!selectable], queryFn: () => api.get<Paged<MemberRow>>('/members', { q: dq, pageSize: 60, selectable: selectable ? 'true' : '' }), enabled: !value && openList });

  const pick = (m: MemberRow) => { onChange({ id: m.id, name: m.fullName }); setOpenList(false); setSearch(''); };

  return (
    <div>
      <p className="mb-1 text-sm font-medium text-slate-700">{label} <span className="text-red-600" aria-hidden>*</span></p>
      {value ? (
        <div className="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="font-medium">{value.name}</span>
          {!presetId && <Button size="sm" onClick={() => onChange(null)}>שינוי חבר</Button>}
        </div>
      ) : (
        <div className="relative">
          <div className="flex gap-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <Input type="search" aria-label="חיפוש חבר קיים" placeholder="הקלדת שם, טלפון או תעודת זהות" className="ps-9" value={search} onFocus={() => search && setOpenList(true)} onChange={(e) => { setSearch(e.target.value); setOpenList(true); }} />
            </div>
            <Button type="button" aria-label="פתיחת רשימת החברים" aria-expanded={openList} onClick={() => setOpenList(!openList)}><ChevronDown className="size-4" aria-hidden /></Button>
          </div>
          {openList && (
            <ul role="listbox" aria-label="חברים" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg sm:w-72">
              {!results.data && <li className="px-3 py-2"><Spinner /></li>}
              {results.data?.items.map((m) => (
                <li key={m.id} role="option" aria-selected={false}><button type="button" className="block w-full px-3 py-1.5 text-start text-sm hover:bg-slate-100" onClick={() => pick(m)}>{m.fullName}</button></li>
              ))}
              {results.data && !results.data.items.length && <li className="px-3 py-2 text-sm text-slate-500">לא נמצאו חברים</li>}
            </ul>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
