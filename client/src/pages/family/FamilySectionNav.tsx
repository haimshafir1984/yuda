import clsx from 'clsx';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../lib/auth';

/** אזור "קשר משפחתי" באפיון הוא אזור אחד: אירועים, סיוע פרטני (גישור ותכניות אישיות), הוצאות והכנסות. כל אחד רואה רק את החלקים שמותרים לו */
const SECTIONS = [
  { to: '/family', label: 'אירועים ורשימות', end: true },
  { to: '/mediations', label: 'גישור משפחתי', end: false },
  { to: '/family/external-meetings', label: 'מפגשי הורים חיצוניים', end: false },
];

export default function FamilySectionNav() {
  const { can } = useAuth();
  const sections = [
    ...(can('family') ? SECTIONS : []),
    ...(can('family') && can('socialWork') ? [{ to: '/family/plans', label: 'תכניות אישיות', end: false }] : []),
    ...(can('family') || can('finance') ? [{ to: '/family/finance', label: 'כספים', end: false }] : []),
  ];
  return (
    <nav aria-label="חלקי אזור קשר משפחתי" className="mb-4 overflow-x-auto border-b border-slate-200 [scrollbar-width:thin]">
      <ul className="flex min-w-max gap-1">
        {sections.map((s) => (
          <li key={s.to}>
            <NavLink
              to={s.to}
              end={s.end}
              className={({ isActive }) =>
                clsx('-mb-px block whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium', isActive ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-600 hover:text-teal-700')
              }
            >
              {s.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
