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
  const activeStatuses = ['confirmed','in_service'];
  for (const record of returns) {
    if (!record || !bm.has(record.bookingId) || tracked.has(record.bookingId)) return fail('invalid_return_link');
    const booking = bm.get(record.bookingId);
    if (booking.status === 'cancelled') return fail('invalid_return_link');
    if (!linked.has(booking.id) && !activeStatuses.includes(booking.status) && booking.status !== 'completed') return fail('booking_not_confirmed');
    if (record.departureDate !== booking.startDate || record.expectedReturn !== booking.endDate) return fail('date_mismatch');
    // A booking not yet confirmed cannot provide evidence of actual travel.
    if (['inquiry','hold'].includes(booking.status) && record.status !== 'planned') return fail('booking_not_confirmed');
    tracked.set(record.bookingId,record);
  }
  function summarize(ids) {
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
    return {bookedTravelers,overdueBookedTravelers, bookings:ids.length, travelers:ids.reduce((n,id)=>n+bm.get(id).travelers,0), untracked:ids.length-records.length, untrackedTravelers:ids.reduce((n,id)=>n+(tracked.has(id)?0:bm.get(id).travelers),0), overdue:summary.queue.overdue, returned:summary.queue.counts.returned, dueToday:summary.deadlines.dueToday, dueNextSevenDays:summary.deadlines.dueNextSevenDays, later:summary.deadlines.later, oneToSevenDays:summary.escalations.oneToSevenDays, eightToThirtyDays:summary.escalations.eightToThirtyDays, overThirtyDays:summary.escalations.overThirtyDays};
  }
  const rows = [];
  for (const campaign of cs) {
    const ids = [...linked].filter(([,id]) => id === campaign.id).map(([id]) => id);
    const row = summarize(ids);
    if (row.ok === false) return row;
    rows.push({campaignId:campaign.id, ...row});
  }
  const standaloneBookings = bs.filter(booking => !linked.has(booking.id));
  const active = standaloneBookings.filter(booking => activeStatuses.includes(booking.status));
  const untracked = active.filter(booking => !tracked.has(booking.id));
  const history = standaloneBookings.filter(booking => booking.status === 'completed' && tracked.has(booking.id));
  // No return record is inferred from a booking's end date.
  const standaloneReturns = summarize([...active,...history].map(booking => booking.id));
  if (standaloneReturns.ok === false) return standaloneReturns;
  const countTravelers = bookings => bookings.reduce((n,booking) => n + booking.travelers,0);
  return {ok:true, rows, standalone:{
    activeBookings:active.length,
    activeTravelers:countTravelers(active),
    activeWithoutReturn:untracked.length,
    activeTravelersWithoutReturn:countTravelers(untracked),
    overdue:standaloneReturns.overdue,
    overdueBookedTravelers:standaloneReturns.bookedTravelers.overdue,
    dueToday:standaloneReturns.dueToday,
    dueNextSevenDays:standaloneReturns.dueNextSevenDays,
    later:standaloneReturns.later,
    oneToSevenDays:standaloneReturns.oneToSevenDays,
    eightToThirtyDays:standaloneReturns.eightToThirtyDays,
    overThirtyDays:standaloneReturns.overThirtyDays,
    bookedTravelers:standaloneReturns.bookedTravelers,
    overdueBookedTravelersBySeverity:standaloneReturns.overdueBookedTravelers,
    returned:standaloneReturns.returned
  }};
}

// Offline operator worklist. This is a read-only projection of validated bookings,
// not a traveler-level return register or a trigger for notifications.
export function campaignReturnWorklist(input, today) {
  const validated = campaignReturnSummary(input, today);
  if (!validated.ok) return validated;
  const bookings = new Map(safeBookings(input.bookings).map(booking => [booking.id, booking]));
  const campaigns = new Map(safeCampaigns(input.campaigns).map(campaign => [campaign.id, campaign]));
  const links = new Map(input.links.map(({bookingId, campaignId}) => [bookingId, campaignId]));
  const day = date => Date.parse(date + 'T00:00:00Z') / 86400000;
  const asOfDay = day(today);
  const items = [];
  for (const record of input.returns) {
    if (record.status === 'planned' || record.status === 'returned') continue;
    const daysOverdue = asOfDay - day(record.expectedReturn);
    if (daysOverdue < 0) continue;
    const booking = bookings.get(record.bookingId);
    const campaign = campaigns.get(links.get(booking.id));
    items.push({
      bookingId: booking.id,
      bookingReference: booking.reference,
      campaignId: campaign?.id ?? null,
      campaignReference: campaign?.reference ?? null,
      expectedReturn: record.expectedReturn,
      daysOverdue,
      timing: daysOverdue > 0 ? 'overdue' : 'due_today',
      returnStatus: record.status,
      bookedTravelers: booking.travelers
    });
  }
  const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  items.sort((a, b) => b.daysOverdue - a.daysOverdue ||
    compareText(a.bookingReference, b.bookingReference) || compareText(a.bookingId, b.bookingId));
  return {ok:true, asOfDate:today, items};
}

// Fictional dashboard only: operational outcomes are not travel evidence.
export const RETURN_FOLLOWUP_KEY = 'zarzour.travel.sample-return-followup.v1';
export const RETURN_FOLLOWUP_OUTCOMES = Object.freeze(['attempted_no_reply','response_received','needs_review']);
const followupKey = row => JSON.stringify([row.bookingId, row.bookingReference, row.expectedReturn]);
function decodeFollowups(raw) {
  try {
    const list = JSON.parse(raw ?? '[]');
    if (!Array.isArray(list)) return null;
    const records = new Map();
    for (const row of list) {
      if (!row || typeof row.bookingId !== 'string' || typeof row.bookingReference !== 'string' ||
          !validIsoDate(row.expectedReturn) || !validIsoDate(row.recordedOn) || row.recordedOn < row.expectedReturn ||
          !RETURN_FOLLOWUP_OUTCOMES.includes(row.outcome)) return null;
      const key = followupKey(row);
      if (records.has(key)) return null;
      const {bookingId,bookingReference,expectedReturn,recordedOn,outcome} = row;
      records.set(key,{bookingId,bookingReference,expectedReturn,recordedOn,outcome});
    }
    return records;
  } catch {
    return null;
  }
}
export function sampleReturnFollowups(input, today, raw) {
  const list = campaignReturnWorklist(input,today);
  if (!list.ok) return list;
  const records = decodeFollowups(raw);
  return {...list,storageValid:records!==null,items:list.items.map(item => {
    const found = records?.get(followupKey(item));
    return {...item,followup:found && found.recordedOn <= today
      ? {outcome:found.outcome,recordedOn:found.recordedOn} : null};
  })};
}
// This saves the latest structured outcome per itinerary, not an audit history.
export function saveSampleReturnFollowup(input, today, raw, bookingId, outcome) {
  const list = campaignReturnWorklist(input,today);
  if (!list.ok) return list;
  if (!RETURN_FOLLOWUP_OUTCOMES.includes(outcome)) return {ok:false,reason:'invalid_outcome'};
  const item = list.items.find(row => row.bookingId === bookingId);
  if (!item) return {ok:false,reason:'not_on_worklist'};
  const records = decodeFollowups(raw);
  if (!records) return {ok:false,reason:'invalid_storage'};
  const key = followupKey(item);
  if ((records.get(key)?.recordedOn ?? '') > today) return {ok:false,reason:'newer_followup_exists'};
  const {bookingReference,expectedReturn} = item;
  records.set(key,{bookingId,bookingReference,expectedReturn,recordedOn:today,outcome});
  return {ok:true,serialized:JSON.stringify([...records.values()])};
}
