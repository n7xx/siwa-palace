import { createServerFn } from '@tanstack/react-start';
import { setResponseHeader } from '@tanstack/react-start/server';
import { queryOptions } from '@tanstack/react-query';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { profileSchema } from './auth-rules';

export const getGuestProfile = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const { data, error } = await context.supabase.from('profiles')
      .select('id, full_name, phone, country, avatar_url').eq('id', context.userId).single();
    if (error) throw new Error('Profile unavailable');
    return data;
  });

export const updateGuestProfile = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => profileSchema.parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const result = await context.supabase.from('profiles').update(data).eq('id', context.userId)
      .select('id, full_name, phone, country, avatar_url').single();
    if (result.error) throw new Error('Profile could not be saved');
    return result.data;
  });

export const guestProfileOptions = (userId: string) => queryOptions({
  queryKey: ['guest-profile', userId],
  queryFn: () => getGuestProfile(),
  staleTime: 60_000,
});