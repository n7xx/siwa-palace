import { describe, expect, it } from 'vitest';
import { BackendNotConfiguredError, isSupabaseConfigured, supabase } from '@/lib/backend/supabase-client';

describe('Frontend-only phase without a connected backend', () => {
  it('reports that no backend is configured', () => {
    expect(isSupabaseConfigured).toBe(false);
  });
  it('refuses backend calls instead of pretending they succeed', () => {
    expect(() => supabase.auth).toThrow(BackendNotConfiguredError);
  });
});
