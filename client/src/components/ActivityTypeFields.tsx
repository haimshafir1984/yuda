import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { socialTypeLabel } from '../lib/format';
import { Checkbox, Field, Select } from './ui';

export interface ActivityValues { activityType: string; fixedType: string; seriesName: string; socialType: string; isSocial: boolean; isHoliday: boolean; isAnniversary: boolean; nationalInsurance: boolean; isInternal: boolean }

/** לפי האפיון: בסדנה שלוש תיבות סימון, באירוע בחירה אחת של סוג ועוד תיבות סימון */
export interface FamilyValue { type: string; linkedId: string }

export default function ActivityTypeFields({ kind, v, onChange, errors = {}, family, onFamily }: { kind: 'WORKSHOP' | 'EVENT'; v: ActivityValues; onChange: (patch: Partial<ActivityValues>) => void; errors?: Record<string, string>; family?: FamilyValue; onFamily?: (f: FamilyValue) => void }) {
  // רק תכניות סדרה פעילות. תכנית שכבר נבחרה נשארת ברשימה גם אם הושבתה
  const series = useQuery({ queryKey: ['series-programs'], queryFn: () => api.get<{ name: string; active: boolean }[]>('/series-programs'), enabled: v.activityType === 'SERIES' });
  const seriesNames = (series.data ?? []).filter((p) => p.active).map((p) => p.name);
  const list = (options: string[], current: string) => [...new Set([...options, ...(current ? [current] : [])])];
  const seriesField = v.activityType === 'SERIES' && (
    <Field label="תכנית סדרה" required error={errors.seriesName} className="max-w-sm"><Select value={v.seriesName} onChange={(e) => onChange({ seriesName: e.target.value })}><option value="">בחירה</option>{list(seriesNames, v.seriesName).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>
  );
  const insurance = <Checkbox label={kind === 'EVENT' ? 'האירוע משויך לביטוח לאומי' : 'הסדנה משויכת לביטוח לאומי'} checked={v.nationalInsurance} onChange={(c) => onChange({ nationalInsurance: c })} />;
  const internal = <Checkbox label={kind === 'EVENT' ? 'אירוע פנימי: לא מתפרסם באתר' : 'סדנה פנימית: לא מתפרסמת באתר'} checked={v.isInternal} onChange={(c) => onChange({ isInternal: c })} />;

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

  return <EventType v={v} onChange={onChange} errors={errors} family={family} onFamily={onFamily} insurance={insurance} internal={internal} />;
}

const TRIP = 'טיול בארץ';
const THURSDAY = 'חמישי בחצר';
const FAMILY_OPTIONS: Record<string, string> = { PARENTS_EVENING: 'ערב הורים / מפגש הורים-ילדים', SUMMARY: 'מפגש סיכום ערב הורים', PARENTS_ACTIVITY: 'פעילות הורים קבוצתית' };
const SOCIAL_OPTIONS = Object.entries(socialTypeLabel).filter(([k]) => k !== 'OTHER');
const MAIN = [['REGULAR', 'אירוע רגיל'], ['THURSDAY', 'חמישי בחצר'], ['FAMILY', 'קשר משפחתי'], ['SOCIAL', 'סוציאלי'], ['PERIODIC', 'תקופתי חוזר']] as const;

/** אירוע: בחירה אחת מחמש אפשרויות בשורה אחת, תת-בחירה לשלוש מהן, ומתחת תיבות סימון */
function EventType({ v, onChange, errors, family, onFamily, insurance, internal }: { v: ActivityValues; onChange: (patch: Partial<ActivityValues>) => void; errors: Record<string, string>; family?: FamilyValue; onFamily?: (f: FamilyValue) => void; insurance: React.ReactNode; internal: React.ReactNode }) {
  const fam = family?.type ?? '';
  const periodic = v.isHoliday || v.isAnniversary || (v.activityType === 'FIXED' && v.fixedType === TRIP);
  const main = fam ? 'FAMILY' : v.isSocial ? 'SOCIAL' : periodic ? 'PERIODIC' : v.activityType === 'FIXED' ? 'THURSDAY' : 'REGULAR';
  const [seriesOn, setSeriesOn] = useState(v.activityType === 'SERIES' || !!v.seriesName);
  const series = useQuery({ queryKey: ['series-programs'], queryFn: () => api.get<{ name: string; active: boolean }[]>('/series-programs'), enabled: seriesOn });
  const evenings = useQuery({ queryKey: ['family', ''], queryFn: () => api.get<{ events: { id: number; name: string; familyType: string }[] }>('/family'), enabled: fam === 'SUMMARY' });
  const seriesNames = [...new Set([...(series.data ?? []).filter((x) => x.active).map((x) => x.name), ...(v.seriesName ? [v.seriesName] : [])])];
  // בסיס: סדרה מסומנת נשמרת כסוג "של תכנית סדרה" רק כשאין סוג אחר
  const base = (on = seriesOn) => (on ? 'SERIES' : 'REGULAR');
  const clear = { fixedType: '', isHoliday: false, isAnniversary: false, isSocial: false };
  const pick = (m: string) => {
    onFamily?.({ type: m === 'FAMILY' ? 'PARENTS_EVENING' : '', linkedId: '' });
    if (m === 'REGULAR') onChange({ ...clear, activityType: base() });
    else if (m === 'THURSDAY') onChange({ ...clear, activityType: 'FIXED', fixedType: THURSDAY });
    else if (m === 'FAMILY') onChange({ ...clear, activityType: base() });
    else if (m === 'SOCIAL') onChange({ ...clear, activityType: base(), isSocial: true, socialType: 'GENERAL' });
    else onChange({ ...clear, activityType: base(), isHoliday: true });
  };
  const pickPeriodic = (k: string) => {
    if (k === 'TRIP') onChange({ ...clear, activityType: 'FIXED', fixedType: TRIP });
    else onChange({ ...clear, activityType: base(), isHoliday: k === 'HOLIDAY', isAnniversary: k === 'ANNIVERSARY' });
  };
  const periodicValue = v.isAnniversary ? 'ANNIVERSARY' : v.activityType === 'FIXED' && v.fixedType === TRIP ? 'TRIP' : 'HOLIDAY';
  const toggleSeries = (on: boolean) => {
    setSeriesOn(on);
    if (!on) onChange({ seriesName: '', ...(v.activityType === 'SERIES' ? { activityType: 'REGULAR' } : {}) });
    else if (v.activityType === 'REGULAR') onChange({ activityType: 'SERIES' });
  };
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">האירוע מוגדר כ</legend>
        <div className="flex flex-wrap gap-2">
          {MAIN.filter(([k]) => k !== 'FAMILY' || family) .map(([k, label]) => (
            <label key={k} className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm ${main === k ? 'border-teal-600 bg-teal-50 font-medium text-teal-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
              <input type="radio" name="event-main-type" className="sr-only" checked={main === k} onChange={() => pick(k)} />{label}
            </label>
          ))}
        </div>
        {errors.activityType && <p className="mt-1 text-sm text-red-600">{errors.activityType}</p>}
      </fieldset>
      {main === 'FAMILY' && (
        <div className="flex flex-wrap gap-4">
          <Field label="סוג קשר משפחתי" className="max-w-sm"><Select value={fam} onChange={(e) => onFamily?.({ type: e.target.value, linkedId: '' })}>{Object.entries(FAMILY_OPTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          {fam === 'SUMMARY' && (
            <Field label="ערב ההורים שאותו מסכמים" required error={errors.linkedWorkshopId} className="max-w-sm">
              <Select value={family?.linkedId ?? ''} onChange={(e) => onFamily?.({ type: fam, linkedId: e.target.value })}>
                <option value="">בחירה</option>
                {(evenings.data?.events ?? []).filter((x) => x.familyType === 'PARENTS_EVENING').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
          )}
        </div>
      )}
      {main === 'SOCIAL' && (
        <Field label="סוג סוציאלי" className="max-w-sm"><Select value={v.socialType === 'OTHER' || !v.socialType ? 'GENERAL' : v.socialType} onChange={(e) => onChange({ socialType: e.target.value })}>{SOCIAL_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      )}
      {main === 'PERIODIC' && (
        <Field label="תקופתי חוזר" className="max-w-sm"><Select value={periodicValue} onChange={(e) => pickPeriodic(e.target.value)}><option value="HOLIDAY">שייך לחג</option><option value="ANNIVERSARY">יומולדת לחצר</option><option value="TRIP">טיול בארץ</option></Select></Field>
      )}
      <div className="flex flex-col gap-3">
        {insurance}
        <Checkbox label="שייך לתכנית סדרה (למשל החצר של יודית)" checked={seriesOn} onChange={toggleSeries} />
        {seriesOn && (
          <Field label="תכנית סדרה" required error={errors.seriesName} className="max-w-sm"><Select value={v.seriesName} onChange={(e) => onChange({ seriesName: e.target.value })}><option value="">בחירה</option>{seriesNames.map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>
        )}
        {internal}
      </div>
    </div>
  );
}
