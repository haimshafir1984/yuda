import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { FIXED_EVENT_OPTIONS, activityTypeLabel, socialTypeLabel } from '../lib/format';
import { Checkbox, Field, Select } from './ui';

export interface ActivityValues { activityType: string; fixedType: string; seriesName: string; socialType: string; isHoliday: boolean; isAnniversary: boolean }

/** בחירת סוג הסדנה / האירוע לפי האפיון, כולל "אירוע ששייך לחג" ו"יומולדת לחצר" */
export default function ActivityTypeFields({ v, onChange, errors = {} }: { v: ActivityValues; onChange: (patch: Partial<ActivityValues>) => void; errors?: Record<string, string> }) {
  // רק תכניות סדרה פעילות. תכנית שכבר נבחרה נשארת ברשימה גם אם הושבתה
  const series = useQuery({ queryKey: ['series-programs'], queryFn: () => api.get<{ name: string; active: boolean }[]>('/series-programs'), enabled: v.activityType === 'SERIES' });
  const seriesNames = (series.data ?? []).filter((p) => p.active).map((p) => p.name);
  const list = (options: string[], current: string) => [...new Set([...options, ...(current ? [current] : [])])];
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="סוג הסדנה / האירוע" hint="לסינון. סדנאות ואירועים סוציאליים נחשבים שירות סוציאלי">
          <Select value={v.activityType} onChange={(e) => onChange({ activityType: e.target.value })}>{Object.entries(activityTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </Field>
        {v.activityType === 'FIXED' && <Field label="איזה אירוע קבוע" required error={errors.fixedType}><Select value={v.fixedType} onChange={(e) => onChange({ fixedType: e.target.value })}><option value="">בחירה</option>{list(FIXED_EVENT_OPTIONS, v.fixedType).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>}
        {v.activityType === 'SERIES' && <Field label="תכנית סדרה" required error={errors.seriesName}><Select value={v.seriesName} onChange={(e) => onChange({ seriesName: e.target.value })}><option value="">בחירה</option>{list(seriesNames, v.seriesName).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>}
        {v.activityType === 'SOCIAL' && <Field label="סוג סוציאלי"><Select value={v.socialType || 'GENERAL'} onChange={(e) => onChange({ socialType: e.target.value })}>{Object.entries(socialTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
      </div>
      <div className="flex flex-wrap gap-5">
        <Checkbox label="אירוע ששייך לחג" checked={v.isHoliday} onChange={(c) => onChange({ isHoliday: c })} />
        <Checkbox label="אירוע יומולדת לחצר" checked={v.isAnniversary} onChange={(c) => onChange({ isAnniversary: c })} />
      </div>
    </div>
  );
}
