import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCampaignReturns} from './campaign-return-tracking.mjs';
const today='2026-11-29';
const row=(campaignCode,expectedReturn='2026-11-28')=>({campaignCode,status:'departed',expectedReturn});
test('groups and sorts campaigns, preserving overdue and deadline counts',()=>{
 const result=summarizeCampaignReturns([row('B',today),row('A'),row('A','2026-12-02')],today);
 assert.equal(result.ok,true);
 assert.equal(result.total,3);
 assert.deepEqual(result.campaigns.map(c=>c.campaignCode),['A','B']);
 assert.equal(result.campaigns[0].queue.overdue,1);
 assert.equal(result.campaigns[0].deadlines.dueNextSevenDays,1);
 assert.equal(result.campaigns[1].deadlines.dueToday,1);
});
test('empty batch',()=>assert.deepEqual(summarizeCampaignReturns([],today),{ok:true,asOfDate:today,total:0,campaigns:[]}));
test('invalid records reject entire batch',()=>{
 assert.equal(summarizeCampaignReturns([row('A'),row('B','2026-02-30')],today).ok,false);
 assert.equal(summarizeCampaignReturns([row('A'),row('')],today).ok,false);
 assert.equal(summarizeCampaignReturns([], 'invalid').ok,false);
});
test('does not mutate input or return extra fields',()=>{
 const record=Object.freeze({...row('A'),extra:'synthetic'});
 const result=summarizeCampaignReturns(Object.freeze([record]),today);
 assert.equal(result.ok,true);
 assert.equal(JSON.stringify(result).includes('synthetic'),false);
});
