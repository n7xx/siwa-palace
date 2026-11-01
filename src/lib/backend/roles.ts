import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase-client';
import { useGuestAuth } from '@/lib/auth-context';

export interface StaffRole { loading: boolean; isAdmin: boolean; isStaff: boolean; userId: string | null }

/** Roles come from the database (user_roles); RLS enforces them independently of this UI hint. */
export function useStaffRole(): StaffRole {
  const { user, loading } = useGuestAuth();
  const q = useQuery({
    queryKey: ['staff-role', user?.id ?? 'anon'],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', user!.id);
      if (error) throw error;
      return data.map(r => r.role);
    },
  });
  const roles = q.data ?? [];
  const isAdmin = roles.includes('admin');
  return { loading: loading || (!!user && q.isLoading), isAdmin, isStaff: isAdmin || roles.includes('staff'), userId: user?.id ?? null };
}

/** One-off role lookup right after sign-in, before the cached hook has refreshed. */
export async function fetchIsStaff(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
  if (error) return false;
  return data.some(r => r.role === 'admin' || r.role === 'staff');
}
