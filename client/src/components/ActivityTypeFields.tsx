import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { FIXED_EVENT_OPTIONS, socialTypeLabel } from '../lib/format';
import { Checkbox, Field, Select } from './ui';

export interface ActivityValues { activityType: string; fixedType: string; seriesName: string; socialType: string; isSocial: boolean; isHoliday: boolean; isAnniversary: boolean; nationalInsurance: boolean; isInternal: boolean }

/** הבחירה היחידה של אירוע, מתוך השדות שנשמרים */
const eventType = (v: ActivityValues) => (v.activityType === 'FIXED' || v.activityType === 'SERIES' ? v.activityType : v.isHoliday ? 'HOLIDAY' : v.isAnniversary ? 'ANNIVERSARY' : 'REGULAR');

/** לפי האפיון: בסדנה שלוש תיבות סימון, באירוע בחירה אחת של סוג ועוד תיבות סימון */
export default function ActivityTypeFields({ kind, v, onChange, errors = {} }: { kind: 'WORKSHOP' | 'EVENT'; v: ActivityValues; onChange: (patch: Partial<ActivityValues>) => void; errors?: Record<string, string> }) {
  // רק תכניות סדרה פעילות. תכנית שכבר נבחרה נשארת ברשימה גם אם הושבתה
  const series = useQuery({ queryKey: ['series-programs'], queryFn: () => api.get<{ name: string; active: boolean }[]>('/series-programs'), enabled: v.activityType === 'SERIES' });
  const seriesNames = (series.data ?? []).filter((p) => p.active).map((p) => p.name);
  const list = (options: string[], current: string) => [...new Set([...options, ...(current ? [current] : [])])];
  const seriesField = v.activityType === 'SERIES' && (
    <Field label="תכנית סדרה" required error={errors.seriesName} className="max-w-sm"><Select value={v.seriesName} onChange={(e) => onChange({ seriesName: e.target.value })}><option value="">בחירה</option>{list(seriesNames, v.seriesName).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>
  );
  const insurance = <Checkbox label={kind === 'EVENT' ? 'האירוע משויך לביטוח לאומי' : 'הסדנה משויכת לביטוח לאומי'} checked={v.nationalInsurance} onChange={(c) => onChange({ nationalInsurance: c })} />;
  const internal = <Checkbox label={`${kind === 'EVENT' ? 'אירוע פנימי' : 'סדנה פנימית'}: לא מתפרסם באתר, ועובר סטטוסים לפי המועד`} checked={v.isInternal} onChange={(c) => onChange({ isInternal: c })} />;

  if (kind === 'WORKSHOP') {
    // סדנה: אין אירוע קבוע, חג או יומולדת, ולכן הם מתאפסים בכל שינוי כאן
    const only = { fixedType: '', isHoliday: false, isAnniversary: false };
    return (
      <div className="space-y-3">
        <Checkbox label="הסדנה שייכת לתכנית-סדרה" checked={v.activityType === 'SERIES'} onChange={(c) => onChange({ ...only, activityType: c ? 'SERIES' : 'REGULAR' })} />
        {seriesField}
        <div className="flex flex-col gap-3">
          <Checkbox label="סדנה סוציאלית" checked={v.isSocial} onChange={(c) => onChange({ ...only, isSocial: c })} />
          {insurance}
          {internal}
        </div>
      </div>
    );
  }

  const type = eventType(v);
  const pick = (t: string) => onChange({ activityType: t === 'FIXED' || t === 'SERIES' ? t : 'REGULAR', isHoliday: t === 'HOLIDAY', isAnniversary: t === 'ANNIVERSARY' });
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="סוג האירוע" error={errors.activityType}>
          <Select value={type} onChange={(e) => pick(e.target.value)}>
            <option value="REGULAR">אירוע רגיל</option>
            <option value="FIXED">אירוע קבוע</option>
            <option value="HOLIDAY">אירוע ששייך לחג</option>
            <option value="ANNIVERSARY">אירוע יומולדת לחצר</option>
            {/* אירוע שכבר שויך לתכנית סדרה לא מאבד את השיוך */}
            {type === 'SERIES' && <option value="SERIES">של תכנית סדרה</option>}
          </Select>
        </Field>
        {v.activityType === 'FIXED' && <Field label="איזה אירוע קבוע" required error={errors.fixedType}><Select value={v.fixedType} onChange={(e) => onChange({ fixedType: e.target.value })}><option value="">בחירה</option>{list(FIXED_EVENT_OPTIONS, v.fixedType).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>}
      </div>
      {seriesField}
      <div className="flex flex-col gap-3">
        {insurance}
        <Checkbox label="אירוע סוציאלי" checked={v.isSocial} onChange={(c) => onChange({ isSocial: c })} />
        {v.isSocial && <Field label="סוג סוציאלי" className="max-w-sm"><Select value={v.socialType || 'GENERAL'} onChange={(e) => onChange({ socialType: e.target.value })}>{Object.entries(socialTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
        {internal}
      </div>
    </div>
  );
}
