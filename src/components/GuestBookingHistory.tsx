import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CalendarDays, ArrowUpRight, Search, BedDouble, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBooking } from '@/lib/booking/db';
import { accountBookings, filterBookings, type HistoryFilter } from '@/lib/booking/guest-history';
import { todayISO } from '@/lib/booking/engine';
import { reservationPaymentState } from '@/lib/booking/payment-state';
import { useI18n, pick } from '@/lib/i18n';
import { useGuestCopy } from '@/lib/guest-copy';
import { useBc } from '@/lib/booking/copy';
import { formatDate } from '@/lib/currency';
import { usePriceDisplay } from '@/lib/use-price-display';

export function GuestBookingHistory({ guestUserId }: { guestUserId: string }) {
  const { data } = useBooking(); const ac = useGuestCopy(); const bc = useBc();
  const { lang } = useI18n(); const { price } = usePriceDisplay();
  const [filter, setFilter] = useState<HistoryFilter>('all'); const [search, setSearch] = useState('');
  const bookings = useMemo(() => accountBookings(data.reservations, guestUserId), [data.reservations, guestUserId]);
  const today = todayISO(); const results = filterBookings(bookings, filter, today, search);
  const tabs = [{ key: 'all', label: 'allBookings' }, { key: 'upcoming', label: 'upcoming' }, { key: 'history', label: 'history' }] as const;
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5"><h2 className="flex items-center gap-3 font-display text-3xl"><CalendarDays aria-hidden className="size-5 text-primary" />{ac('bookings')}</h2><span className="text-sm text-muted-foreground">{bookings.length}</span></div>
    <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><FlaskConical aria-hidden className="mt-0.5 size-4 shrink-0 text-copper" />{ac('localHistory')}</p>
    <div className="mt-6 flex flex-wrap gap-2 border-b border-border pb-4" role="tablist" aria-label={ac('bookings')}>
      {tabs.map(tab => <Button key={tab.key} role="tab" aria-selected={filter === tab.key} variant={filter === tab.key ? 'secondary' : 'ghost'} onClick={() => setFilter(tab.key)} className="h-auto min-h-11 whitespace-normal px-3 text-xs">{ac(tab.label)}<span className="text-muted-foreground">{filterBookings(bookings, tab.key, today).length}</span></Button>)}
    </div>
    {bookings.length > 0 && <div className="relative mt-5"><Search aria-hidden className="absolute start-3.5 top-3.5 size-4 text-muted-foreground" /><input aria-label={ac('searchBookings')} placeholder={ac('searchBookings')} value={search} onChange={event => setSearch(event.target.value)} className="h-11 w-full rounded-md border border-input bg-card ps-10 pe-3 text-sm" /></div>}
    {results.length === 0 ? <div className="py-14 text-center"><CalendarDays aria-hidden className="mx-auto mb-5 size-10 text-primary/50" /><h3 className="font-display text-2xl">{ac(bookings.length === 0 ? 'noBookings' : 'noMatches')}</h3><Button asChild variant="hospitality" className="mt-6 h-auto min-h-12 whitespace-normal"><Link to="/book">{ac('choose')}<ArrowUpRight aria-hidden className="rtl:-scale-x-100" /></Link></Button></div> :
    <ul className="mt-5 space-y-4">{results.map(reservation => {
      const category = data.categories.find(item => item.id === reservation.categoryId);
      const payment = reservationPaymentState(data, reservation);
      const terminal = ['cancelled', 'expired', 'refund_pending', 'refunded'].includes(reservation.status);
      return <li key={reservation.id} className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/15 px-5 py-3"><bdi className="font-mono text-sm">{reservation.reference}</bdi><span className={`rounded-md px-2.5 py-1 text-xs ${terminal ? 'bg-muted text-muted-foreground' : 'bg-secondary text-secondary-foreground'}`}>{bc(`bk.status.${reservation.status}`)}</span></div>
        <div className="grid gap-5 p-5 sm:grid-cols-[100px_minmax(0,1fr)]">
          {category?.photos[0] ? <img src={category.photos[0]} alt={pick(category.name, lang)} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover sm:aspect-square" /> : <span className="grid aspect-square place-items-center rounded-md bg-secondary"><BedDouble aria-hidden className="size-7 text-primary" /></span>}
          <div className="min-w-0"><h3 className="font-display text-2xl">{category ? pick(category.name, lang) : bc('bk.review.room')}</h3><p className="mt-2 text-sm text-muted-foreground">{formatDate(reservation.checkIn, lang)} → {formatDate(reservation.checkOut, lang)}</p><p className="mt-1 text-xs text-muted-foreground">{reservation.nights} {bc('bk.results.nights')} · {reservation.adults + reservation.children} {bc('bk.search.guests')} · {reservation.rooms} {bc('bk.search.rooms')}</p>
            <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs text-muted-foreground">{bc('bk.review.total')}</p><p className="mt-1 font-display text-2xl">{price(reservation.price.totalMinor)}</p>{!terminal && payment.state !== 'invalid' && <p className="mt-1 text-xs text-muted-foreground">{bc('bk.review.balance')}: {price(payment.outstandingMinor)}</p>}</div><Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal"><Link to="/book/confirmation/$ref" params={{ ref: reservation.reference }}>{ac('viewBooking')}<ArrowUpRight aria-hidden className="rtl:-scale-x-100" /></Link></Button></div>
          </div>
        </div>
      </li>;
    })}</ul>}
  </div>;
}