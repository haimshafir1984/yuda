import clsx from 'clsx';

/** הלוגו של החצר. הקובץ ב-public/brand */
export default function BrandLogo({ className }: { className?: string }) {
  return <img src="/brand/logo.jpg" alt="החצר של יודה" width={480} height={480} className={clsx('rounded-lg', className)} />;
}
