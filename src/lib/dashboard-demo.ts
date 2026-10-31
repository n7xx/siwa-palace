import type { BookingData, Reservation, ReservationStatus } from './booking/types';
import type { StoreData } from './types';
import { addCalendarDays, categoryAvailability, quote, todayISO } from './booking/engine';
import { demoL } from './dashboard-copy';
import { roomReferencePhotos } from './room-reference-media';

export function enrichBookingDemo(base: BookingData): BookingData {
  const data = structuredClone(base);
  const today = todayISO();
  const names = ['Maya Hassan', 'Omar Nabil', 'Lina Moreau', 'Adam Fischer', 'Sara Rossi', 'Nour Karim', 'Alex Morgan', 'Leila Samir'];
  const scenarios: {offset: number; nights: number; status: ReservationStatus; plan: number; paid: boolean; refund?: boolean; pending?: boolean}[] = [
    {offset: 0, nights: 3, status: 'confirmed', plan: 0, paid: false},
    {offset: -2, nights: 2, status: 'confirmed', plan: 2, paid: true},
    {offset: 2, nights: 4, status: 'confirmed', plan: 3, paid: true},
    {offset: 6, nights: 3, status: 'awaiting_payment', plan: 2, paid: false},
    {offset: 10, nights: 2, status: 'pending', plan: 1, paid: false},
    {offset: 14, nights: 3, status: 'refunded', plan: 2, paid: true, refund: true},
    {offset: 17, nights: 2, status: 'payment_failed', plan: 3, paid: false},
    {offset: 20, nights: 4, status: 'refund_pending', plan: 2, paid: true, pending: true},
  ];
  scenarios.forEach((scenario, i) => {
    const id = `demo-reservation-${i + 1}`;
    if (data.reservations.some(r => r.id === id)) return;
    const plan = data.ratePlans.filter(p => p.sample)[scenario.plan];
    const category = data.categories.find(c => c.id === plan?.categoryId && c.sample);
    if (!plan || !category) return;
    const checkIn = addCalendarDays(today, scenario.offset);
    const checkOut = addCalendarDays(checkIn, scenario.nights);
    if (['confirmed','pending','awaiting_payment'].includes(scenario.status) && categoryAvailability(data, category.id, checkIn, checkOut) < 1) return;
    const pricing = quote({ category, ratePlan: plan, checkIn: today, checkOut: addCalendarDays(today, scenario.nights), rooms: 1, adults: category.maxOccupancy,
      children: 0, taxPercent: data.settings.taxPercent, serviceFeeMinor: data.settings.serviceFeeMinor });
    if (!pricing.ok) return;
    const price = {...pricing.price, nightly: pricing.price.nightly.map((n,j) => ({...n,date:addCalendarDays(checkIn,j)}))};
    const createdAt = `${addCalendarDays(today, -i - 1)}T10:30:00.000Z`;
    const reservation: Reservation = { id, reference: `SP-DEMO${i+1}`, categoryId: category.id, roomId: null, ratePlanId: plan.id, checkIn, checkOut,
      nights: scenario.nights, rooms: 1, adults: category.maxOccupancy, children: 0,
      guest: {name: names[i] ?? 'Demo guest', email:`guest${i+1}@example.invalid`, phone:'', country:['Egypt','France','Germany','Italy'][i%4] ?? 'Egypt', arrivalTime:'15:00', requests:'Fictional guest for demonstration only'},
      status: scenario.status, price, ratePlanSnapshot:{name:plan.name,cancellation:plan.cancellation,payment:plan.payment}, createdAt, updatedAt:createdAt, notes:'Fictional sample reservation · no real guest or money', sample:true };
    data.reservations.push(reservation);
    const amount = price.depositMinor || price.totalMinor;
    data.payments.push({id:`demo-payment-${i+1}`,reservationId:id,kind:'payment',amountMinor:amount,currency:'EGP',status:scenario.paid?'simulated_success':scenario.status==='payment_failed'?'simulated_failed':'simulated_pending',createdAt,simulated:true});
    if (scenario.refund || scenario.pending) data.payments.push({id:`demo-refund-${i+1}`,reservationId:id,kind:'refund',amountMinor:amount,currency:'EGP',status:scenario.refund?'simulated_refund_completed':'simulated_refund_pending',createdAt,simulated:true});
    data.audit.push({id:`demo-audit-${i+1}`,at:createdAt,action:`sample_${scenario.status}`,detail:reservation.reference});
  });
  const room = data.rooms.find(r => r.sample && r.categoryId.includes('triple'));
  if (room && !data.blocks.some(b => b.id === 'demo-maintenance')) data.blocks.push({id:'demo-maintenance',roomId:room.id,start:addCalendarDays(today,7),end:addCalendarDays(today,9),reason:'Sample · routine maintenance'});
  return data;
}

export function enrichEditorialDemo(base: StoreData): StoreData {
  const label = demoL('Sample · style reference, not Siwa Palace','تجريبي · صور مرجعية مش الفندق','Exemple · référence de style, pas Siwa Palace','Beispiel · Stilreferenz, nicht Siwa Palace','Esempio · riferimento di stile, non Siwa Palace','Ejemplo · referencia de estilo, no Siwa Palace','Пример · стиль, не Siwa Palace');
  const content = {id:'demo-content-intro',key:'demo.intro',sample:true,status:'published' as const,
    title:demoL('Your oasis stay · sample','إقامتك في الواحة · تجريبي','Votre séjour dans l’oasis · exemple','Ihr Oasenaufenthalt · Beispiel','Il tuo soggiorno nell’oasi · esempio','Tu estancia en el oasis · ejemplo','Ваш отдых в оазисе · пример'),
    body:demoL('Explore sample single, double and triple rooms, choose your dates and try a simulated reservation. This is fictional demonstration content, not verified property information.','شوف الغرف الفردية والمزدوجة والثلاثية التجريبية، اختار التواريخ وجرّب الحجز. ده محتوى تجريبي مش معلومات مؤكدة عن الفندق.','Découvrez des chambres fictives et testez une réservation simulée. Ce contenu de démonstration ne décrit pas la propriété réelle.','Entdecken Sie Beispielzimmer und testen Sie eine simulierte Buchung. Dies sind keine bestätigten Angaben zur Unterkunft.','Scopri camere di esempio e prova una prenotazione simulata. Queste non sono informazioni verificate sulla struttura.','Explora habitaciones de ejemplo y prueba una reserva simulada. No son datos verificados del establecimiento.','Выберите пример номера и попробуйте симуляцию бронирования. Это не подтверждённые сведения об отеле.')};
  const faq = {id:'demo-faq',sample:true,status:'published' as const,
    question:demoL('Is this a real booking?','هل ده حجز حقيقي؟','Est-ce une vraie réservation ?','Ist dies eine echte Buchung?','È una prenotazione reale?','¿Es una reserva real?','Это настоящее бронирование?'),
    answer:demoL('No. Sample reservations are saved only in this browser. Payments are simulated and no real money moves.','لأ. الحجوزات التجريبية بتتحفظ في المتصفح ده بس، والدفع محاكاة من غير فلوس حقيقية.','Non. Les réservations sont locales à ce navigateur et aucun argent réel ne circule.','Nein. Buchungen bleiben in diesem Browser. Zahlungen sind simuliert, ohne echtes Geld.','No. Le prenotazioni restano in questo browser. I pagamenti sono simulati, senza denaro reale.','No. Las reservas quedan en este navegador. Los pagos son simulados, sin dinero real.','Нет. Бронирования сохраняются только в этом браузере. Реальные деньги не переводятся.')};
  const gallery = roomReferencePhotos('double').slice(0,6).map((p,i) => ({id:`demo-gallery-${i}`,url:p.url,type:'image' as const,category:'rooms',caption:label,alt:p.alt,visible:true,order:i+1,isPlaceholder:false,sample:true}));
  return {...base,content:base.content.some(c=>c.id===content.id)?base.content:[...base.content,content],faqs:base.faqs.some(f=>f.id===faq.id)?base.faqs:[...base.faqs,faq],gallery:[...base.gallery,...gallery.filter(g=>!base.gallery.some(x=>x.id===g.id))]};
}
