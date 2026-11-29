import { summarizeReturnOperations, validIsoDate } from './return-tracking.mjs';

/**
 * Offline prototype: group synthetic return records by opaque campaign code.
 * No persistence, identities, notifications or financial operations.
 * Reject the entire batch on invalid input; never report partial totals.
 */
export function summarizeCampaignReturns(records, today) {
  if (!Array.isArray(records) || !validIsoDate(today)) return {ok:false,reason:'invalid_input'};
  const groups = new Map();
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        typeof record.campaignCode !== 'string' || !/^[A-Z0-9_-]{1,40}$/.test(record.campaignCode)) {
      return {ok:false,reason:'invalid_campaign_record'};
    }
    const {campaignCode,status,expectedReturn,actualReturn,departureDate} = record;
    if (!groups.has(campaignCode)) groups.set(campaignCode, []);
    groups.get(campaignCode).push({status,expectedReturn,actualReturn,departureDate});
  }
  const campaigns = [];
  for (const code of [...groups.keys()].sort()) {
    const summary = summarizeReturnOperations(groups.get(code), today);
    if (!summary.ok) return {ok:false,reason:'invalid_return_record'};
    campaigns.push({campaignCode:code,...summary});
  }
  return {ok:true,asOfDate:today,total:records.length,campaigns};
}
