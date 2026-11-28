/** Offline return-tracking rules; no database, PII or payment operations. */
export const RETURN_STATES=Object.freeze(['planned','departed','return_due','returned','follow_up']);
const NEXT={planned:['departed'],departed:['return_due','returned'],return_due:['returned','follow_up'],follow_up:['returned'],returned:[]};
export function validIsoDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [y,m,d]=value.split('-').map(Number);
 if(y<2000||y>9999)return false;
 const date=new Date(Date.UTC(y,m-1,d));
 return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d;
}

// Optional departure date preserves compatibility with historical preview records.
function departureError(departureDate,expectedReturn,actualReturn,today,status){
 if(departureDate===undefined)return null;
 if(!validIsoDate(departureDate))return 'invalid_departure_date';
 if(expectedReturn<departureDate)return 'return_before_departure';
 if(actualReturn!==null&&actualReturn<departureDate)return 'actual_before_departure';
 if(status!=='planned'&&departureDate>today)return 'future_departure';
 return null;
}
export function evaluateReturnStatus(record,today){
 if(!record||typeof record!=='object'||Array.isArray(record))return {ok:false,reason:'invalid_record'};
 const {status,expectedReturn,actualReturn=null,departureDate}=record;
 if(!RETURN_STATES.includes(status))return {ok:false,reason:'invalid_status'};
 if(!validIsoDate(expectedReturn)||!validIsoDate(today))return {ok:false,reason:'invalid_date'};
 if(actualReturn!==null&&!validIsoDate(actualReturn))return {ok:false,reason:'invalid_actual_return'};
 if(status==='returned'&&actualReturn===null)return {ok:false,reason:'missing_actual_return'};
 // A completed return cannot be evidenced by a date later than the review date.
 if(status==='returned'&&actualReturn>today)return {ok:false,reason:'future_actual_return'};
 if(status!=='returned'&&actualReturn!==null)return {ok:false,reason:'unexpected_actual_return'};
 const chronology=departureError(departureDate,expectedReturn,actualReturn,today,status);
 if(chronology)return {ok:false,reason:chronology};
 if(['return_due','follow_up'].includes(status)&&today<=expectedReturn)return {ok:false,reason:'not_overdue'};
 const overdue=status!=='returned'&&status!=='planned'&&today>expectedReturn;
 return {ok:true,status,overdue,suggestedStatus:overdue&&status==='departed'?'return_due':status};
}
export function validateReturnTransition(from,to,options={}){
 if(!options||typeof options!=='object'||Array.isArray(options))return {ok:false,reason:'invalid_input'};
 const {expectedReturn,actualReturn=null,today,departureDate}=options;
 if(!RETURN_STATES.includes(from)||!RETURN_STATES.includes(to))return {ok:false,reason:'invalid_status'};
 if(!NEXT[from].includes(to))return {ok:false,reason:'invalid_transition'};
 if(!validIsoDate(today)||!validIsoDate(expectedReturn))return {ok:false,reason:'invalid_date'};
 if(to==='returned'&&(!validIsoDate(actualReturn)||actualReturn>today))return {ok:false,reason:'invalid_actual_return'};
 if(to!=='returned'&&actualReturn!==null)return {ok:false,reason:'unexpected_actual_return'};
 const chronology=departureError(departureDate,expectedReturn,actualReturn,today,to);
 if(chronology)return {ok:false,reason:chronology};
 if(['return_due','follow_up'].includes(to)&&today<=expectedReturn)return {ok:false,reason:'not_overdue'};
 return {ok:true};
}

/**
 * Aggregate an offline queue without exposing traveler identities or changing records.
 * Invalid records fail the entire summary to prevent misleading partial counts.
 * Only status and expected/actual return dates are inspected.
 */
export function summarizeReturnQueue(records,today){
 if(!Array.isArray(records)||!validIsoDate(today))return {ok:false,reason:'invalid_input'};
 const counts=Object.fromEntries(RETURN_STATES.map(state=>[state,0]));
 let overdue=0,needsReview=0;
 for(const record of records){
  if(!record||typeof record!=='object'||Array.isArray(record))return {ok:false,reason:'invalid_record'};
  const result=evaluateReturnStatus({
   status:record.status,expectedReturn:record.expectedReturn,actualReturn:record.actualReturn??null,departureDate:record.departureDate
  },today);
  if(!result.ok)return {ok:false,reason:'invalid_record'};
  counts[result.status]++;
  if(result.overdue)overdue++;
  if(result.overdue)needsReview++;
 }
 return {ok:true,total:records.length,counts,overdue,needsReview};
}

/**
 * Read-only, identity-free deadline buckets for an operator's offline return queue.
 * Planned and completed trips are excluded; every invalid record rejects the batch.
 * No alerts, persistence, or status changes are performed.
 */
export function summarizeReturnDeadlines(records,today){
 if(!Array.isArray(records)||!validIsoDate(today))return {ok:false,reason:'invalid_input'};
 const summary={overdue:0,dueToday:0,dueNextSevenDays:0,later:0};
 const todayMs=Date.parse(today+'T00:00:00Z');
 for(const record of records){
  if(!record||typeof record!=='object'||Array.isArray(record))return {ok:false,reason:'invalid_record'};
  const result=evaluateReturnStatus({
   status:record.status,expectedReturn:record.expectedReturn,actualReturn:record.actualReturn??null,departureDate:record.departureDate
  },today);
  if(!result.ok)return {ok:false,reason:'invalid_record'};
  if(result.status==='returned'||result.status==='planned')continue;
  const days=(Date.parse(record.expectedReturn+'T00:00:00Z')-todayMs)/86400000;
  if(days<0)summary.overdue++;
  else if(days===0)summary.dueToday++;
  else if(days<=7)summary.dueNextSevenDays++;
  else summary.later++;
 }
 return {ok:true,...summary};
}

/**
 * Read-only overdue escalation tiers for operator review. No traveler identifiers,
 * notifications, database writes, or automatic state changes.
 * Every invalid record fails the whole batch, including excluded statuses.
 */
export function summarizeOverdueEscalations(records,today){
 if(!Array.isArray(records)||!validIsoDate(today))return {ok:false,reason:'invalid_input'};
 const tiers={oneToSevenDays:0,eightToThirtyDays:0,overThirtyDays:0};
 const todayMs=Date.parse(today+'T00:00:00Z');
 for(const record of records){
  if(!record||typeof record!=='object'||Array.isArray(record))return {ok:false,reason:'invalid_record'};
  const result=evaluateReturnStatus({
   status:record.status,expectedReturn:record.expectedReturn,actualReturn:record.actualReturn??null,departureDate:record.departureDate
  },today);
  if(!result.ok)return {ok:false,reason:'invalid_record'};
  if(!result.overdue)continue;
  const days=(todayMs-Date.parse(record.expectedReturn+'T00:00:00Z'))/86400000;
  if(days<=7)tiers.oneToSevenDays++;
  else if(days<=30)tiers.eightToThirtyDays++;
  else tiers.overThirtyDays++;
 }
 return {ok:true,...tiers};
}

/**
 * One read-only operational snapshot for a future operator dashboard.
 * Reuses the validated summaries; no identities, network access or writes.
 * Any invalid record rejects the whole snapshot instead of partial reporting.
 */
export function summarizeReturnOperations(records,today){
 const queue=summarizeReturnQueue(records,today);
 if(!queue.ok)return queue;
 const deadlines=summarizeReturnDeadlines(records,today);
 if(!deadlines.ok)return deadlines;
 const escalations=summarizeOverdueEscalations(records,today);
 if(!escalations.ok)return escalations;
 if(queue.overdue!==deadlines.overdue||
    queue.overdue!==escalations.oneToSevenDays+escalations.eightToThirtyDays+escalations.overThirtyDays){
  return {ok:false,reason:'inconsistent_summary'};
 }
 // Anchor every snapshot to its UTC review date for audit-safe comparisons.
 return {ok:true,asOfDate:today,queue,deadlines,escalations};
}
