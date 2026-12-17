import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, EmptyState, ErrorBlock, PageHeader, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import RequestsOverview from './RequestsOverview';

interface PendingItem { key: string; label: string; count: number; to: string }

/** המסך הראשי: מה ממתין לטיפול של המשתמש, לפי התפקיד הפעיל שלו */
export default function HomePage() {
  const { me } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['home-pending'], queryFn: () => api.get<{ items: PendingItem[] }>('/home/pending'), refetchInterval: 60_000 });
  const waiting = data?.items.filter((i) => i.count > 0) ?? [];

  return (
    <>
      <PageHeader title={me?.user ? `שלום, ${me.user.name}` : 'מסך ראשי'} subtitle={me?.user ? `${me.user.roleLabel}. מה שממתין לטיפולך:` : undefined} breadcrumbs={[{ label: 'מסך ראשי' }]} />
      {isLoading && <Spinner />}
      {error && <ErrorBlock error={error} onRetry={() => void refetch()} />}
      {data && waiting.length === 0 && (
        <EmptyState title="אין כרגע דבר שממתין לטיפולך" text={data.items.length ? 'כשתגיע פנייה או בקשה חדשה, היא תופיע כאן.' : 'לתפקיד הזה אין עדיין פריטים שמופיעים במסך הראשי. אפשר להיכנס לאזורים דרך התפריט.'} />
      )}
      {waiting.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="ממתין לטיפול">
          {waiting.map((i) => (
            <li key={i.key}>
              <Link to={i.to} className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700">
                <Card className="flex items-center gap-4 p-4 hover:border-teal-600">
                  <span className="min-w-12 rounded-full bg-red-50 px-3 py-1.5 text-center text-2xl font-bold text-red-700" aria-hidden>{i.count}</span>
                  <span className="text-sm font-medium text-slate-900"><span className="sr-only">{i.count} </span>{i.label}</span>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data && waiting.length === 0 && data.items.length > 0 && (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-600"><CheckCircle2 className="size-4 text-green-700" aria-hidden /> בדקנו: {data.items.map((i) => i.label).join(', ')}.</p>
      )}
      <RequestsOverview />
    </>
  );
}
