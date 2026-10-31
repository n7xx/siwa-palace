import { describe, it, expect } from 'vitest';
import { seedBookingData } from './fixtures/booking-fixture';
import { accountBookings, filterBookings } from '@/lib/booking/guest-history';
import type { Reservation } from '@/lib/booking/types';
import { quote } from '@/lib/booking/engine';

describe('guest booking history', () => {
  const seed = seedBookingData();
  const category = seed.categories[1]; const rate = seed.ratePlans[3];
  if (!category || !rate) throw new Error('Missing sample category/rate');
  const priced = quote({ category, ratePlan: rate, checkIn: '2026-12-01', checkOut: '2026-12-03', adults: 2, children: 0, rooms: 1, taxPercent: 0, serviceFeeMinor: 0 });
  if (!priced.ok) throw new Error('Missing test quote');
  const base: Reservation = { id: 'base', reference: 'SP-BASE', categoryId: category.id, roomId: null, ratePlanId: rate.id, checkIn: '2026-12-01', checkOut: '2026-12-03', nights: 2, rooms: 1, adults: 2, children: 0, guest: { name: 'Guest', email: 'guest@example.com', phone: '', country: 'EG', arrivalTime: '', requests: '' }, status: 'confirmed', price: priced.price, ratePlanSnapshot: { name: rate.name, cancellation: rate.cancellation, payment: rate.payment }, createdAt: '2026-10-24T10:00:00Z', updatedAt: '2026-10-24T10:00:00Z', notes: '' };
  const rows: Reservation[] = [
    { ...base, id: 'future', reference: 'SP-FUTURE', guestUserId: 'guest-a', status: 'confirmed' as const, checkOut: '2026-12-03', createdAt: '2026-10-24T10:00:00Z' },
    { ...base, id: 'past', reference: 'SP-PAST', guestUserId: 'guest-a', status: 'confirmed' as const, checkOut: '2026-10-24', createdAt: '2026-10-23T10:00:00Z' },
    { ...base, id: 'cancelled', reference: 'SP-CANCELLED', guestUserId: 'guest-a', status: 'cancelled' as const, checkOut: '2026-12-03', createdAt: '2026-10-22T10:00:00Z' },
    { ...base, id: 'other', guestUserId: 'guest-b' },
    { ...base, id: 'unattributed' },
  ];
  it('shows only explicitly account-linked bookings, never same-email legacy or other-account records', () => {
    expect(accountBookings(rows, 'guest-a').map(row => row.id)).toEqual(['future', 'past', 'cancelled']);
    expect(accountBookings(rows, '')).toEqual([]);
  });
  it('includes all the guest’s bookings without changing their frozen totals', () => {
    const all = accountBookings(rows, 'guest-a');
    expect(filterBookings(all, 'all', '2026-10-24')).toHaveLength(3);
    expect(all.map(row => row.price.totalMinor)).toEqual([300000, 300000, 300000]);
  });
  it('places checked-out and cancelled bookings in history and keeps future active stays upcoming', () => {
    const all = accountBookings(rows, 'guest-a');
    expect(filterBookings(all, 'upcoming', '2026-10-24').map(row => row.id)).toEqual(['future']);
    expect(filterBookings(all, 'history', '2026-10-24').map(row => row.id)).toEqual(['past', 'cancelled']);
  });
  it('searches a booking reference without losing the selected history filter', () => {
    expect(filterBookings(rows, 'history', '2026-10-24', ' sp-past ').map(row => row.id)).toEqual(['past']);
    expect(filterBookings(rows, 'upcoming', '2026-10-24', 'SP-PAST')).toEqual([]);
  });
});