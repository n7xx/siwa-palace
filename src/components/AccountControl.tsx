import { Link } from '@tanstack/react-router';
import { UserRound } from 'lucide-react';
import { useGuestAuth } from '@/lib/auth-context';
import { useGuestCopy } from '@/lib/guest-copy';
import { Button } from '@/components/ui/button';

export function AccountControl({ compact = false }: { compact?: boolean }) {
  const { user, loading } = useGuestAuth();
  const ac = useGuestCopy();
  const label = ac(user ? 'account' : 'signIn');
  return <Button asChild variant="ghost" className={`account-control min-h-9 text-current hover:bg-current/10 hover:text-current ${compact ? 'size-11 border border-current/20 bg-current/5 p-0' : 'h-auto max-w-40 whitespace-normal px-3 py-1 text-xs'}`}>
    <Link to={user ? '/account' : '/auth'} search={user ? {} : { next: '/account' }} aria-label={label} title={label} aria-busy={loading}>
      <span className={`grid shrink-0 place-items-center rounded-full bg-current/10 ${compact ? 'size-7' : 'size-6'}`}><UserRound aria-hidden /></span>{!compact && label}
    </Link>
  </Button>;
}