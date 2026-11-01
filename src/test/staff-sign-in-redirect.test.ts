import { describe, expect, it } from 'vitest';
import { postSignInPath } from '@/lib/auth-rules';

describe('post sign-in destination', () => {
  it('sends admins and staff straight to the dashboard instead of the website', () => {
    expect(postSignInPath('/account', true)).toBe('/admin');
    expect(postSignInPath('/', true)).toBe('/admin');
    expect(postSignInPath(undefined, true)).toBe('/admin');
  });
  it('keeps a requested dashboard page for staff', () => {
    expect(postSignInPath('/admin/reservations', true)).toBe('/admin/reservations');
  });
  it('returns guests to where they were', () => {
    expect(postSignInPath('/book/checkout?x=1', false)).toBe('/book/checkout?x=1');
    expect(postSignInPath(undefined, false)).toBe('/account');
  });
});
