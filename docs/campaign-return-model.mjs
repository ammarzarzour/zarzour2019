import { safeBookings } from './bookings-model.mjs';
import { safeCampaigns } from './campaigns-model.mjs';
import { summarizeOverdueEscalations, summarizeReturnDeadlines, summarizeReturnOperations, validIsoDate } from './return-tracking.mjs';

// Offline synthetic preview: one booking belongs to at most one campaign and has at most one return record.
export function campaignReturnSummary(input, today) {
  const fail = reason => ({ok:false, reason});
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('invalid_input');
  const {campaigns, bookings, links, returns} = input;
  if (![campaigns, bookings, links, returns].every(Array.isArray) || !validIsoDate(today)) return fail('invalid_input');
  const cs = safeCampaigns(campaigns), bs = safeBookings(bookings);
  if (cs.length !== campaigns.length || bs.length !== bookings.length) return fail('invalid_register');
  const cm = new Map(cs.map(c => [c.id,c])), bm = new Map(bs.map(b => [b.id,b]));
  const linked = new Map(), tracked = new Map();
  for (const link of links) {
    if (!link || !cm.has(link.campaignId) || !bm.has(link.bookingId) || linked.has(link.bookingId)) return fail('invalid_link');
    if (cm.get(link.campaignId).status === 'cancelled' || bm.get(link.bookingId).status === 'cancelled') return fail('cancelled_link');
    const campaign = cm.get(link.campaignId), booking = bm.get(link.bookingId);
    // Pilgrimage campaigns cannot silently include unrelated services.
    if (['hajj','umrah'].includes(campaign.service) && campaign.service !== booking.service) return fail('service_mismatch');
    linked.set(link.bookingId,link.campaignId);
  }
  for (const record of returns) {
    if (!record || !linked.has(record.bookingId) || tracked.has(record.bookingId)) return fail('invalid_return_link');
    const booking = bm.get(record.bookingId);
    if (record.departureDate !== booking.startDate || record.expectedReturn !== booking.endDate) return fail('date_mismatch');
    // A booking not yet confirmed cannot provide evidence of actual travel.
    if (['inquiry','hold'].includes(booking.status) && record.status !== 'planned') return fail('booking_not_confirmed');
    tracked.set(record.bookingId,record);
  }
  const rows = [];
  for (const campaign of cs) {
    const ids = [...linked].filter(([,id]) => id === campaign.id).map(([id]) => id);
    const records = ids.filter(id => tracked.has(id)).map(id => tracked.get(id));
    const summary = summarizeReturnOperations(records,today);
    if (!summary.ok) return fail('invalid_return');
    // These are booked headcounts, not individually confirmed return outcomes.
    const bookedTravelers = { overdue: 0, dueToday: 0, dueNextSevenDays: 0, later: 0 };
    const overdueBookedTravelers = { oneToSevenDays: 0, eightToThirtyDays: 0, overThirtyDays: 0 };
    for (const id of ids) {
      if (!tracked.has(id)) continue;
      const record = tracked.get(id), travelers = bm.get(id).travelers;
      const bucket = summarizeReturnDeadlines([record],today);
      const severity = summarizeOverdueEscalations([record],today);
      if (!bucket.ok || !severity.ok) return fail('invalid_return');
      for (const key of Object.keys(bookedTravelers)) bookedTravelers[key] += bucket[key] * travelers;
      for (const key of Object.keys(overdueBookedTravelers)) overdueBookedTravelers[key] += severity[key] * travelers;
    }
    rows.push({bookedTravelers,overdueBookedTravelers,campaignId:campaign.id, bookings:ids.length, travelers:ids.reduce((n,id)=>n+bm.get(id).travelers,0), untracked:ids.length-records.length, untrackedTravelers:ids.reduce((n,id)=>n+(tracked.has(id)?0:bm.get(id).travelers),0), overdue:summary.queue.overdue, returned:summary.queue.counts.returned, dueToday:summary.deadlines.dueToday, dueNextSevenDays:summary.deadlines.dueNextSevenDays, later:summary.deadlines.later, oneToSevenDays:summary.escalations.oneToSevenDays, eightToThirtyDays:summary.escalations.eightToThirtyDays, overThirtyDays:summary.escalations.overThirtyDays});
  }
  return {ok:true, rows};
}
