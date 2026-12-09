// Offline regression suite: node --test tests/return-operations-regression.test.mjs
// Synthetic dates only; no network, persistence, payments or traveler identities.
import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeReturnOperations, validateReturnTransition} from '../docs/return-tracking.mjs';
const today='2026-12-09';
const departed=(expectedReturn)=>({status:'departed',expectedReturn,departureDate:'2026-10-01'});
test('deadline and escalation boundaries reconcile across month boundaries',()=>{
 const records=['2026-12-08','2026-12-02','2026-12-01','2026-11-09','2026-11-08','2026-12-09','2026-12-16','2026-12-17'].map(departed);
 const result=summarizeReturnOperations(records,today);
 assert.equal(result.ok,true);
 assert.equal(result.asOfDate,today);
 assert.equal(result.queue.total,8);
 assert.equal(result.queue.overdue,5);
 assert.deepEqual(result.deadlines,{ok:true,overdue:5,dueToday:1,dueNextSevenDays:1,later:1});
 assert.deepEqual(result.escalations,{ok:true,oneToSevenDays:2,eightToThirtyDays:2,overThirtyDays:1});
});
test('invalid excluded records reject the entire snapshot',()=>{
 assert.equal(summarizeReturnOperations([departed('2026-12-08'),{status:'returned',expectedReturn:today,actualReturn:'2026-12-10'}],today).ok,false);
});
test('return cannot precede departure or occur in the future',()=>{
 for(const actualReturn of ['2026-10-01','2026-12-10']){
  assert.equal(validateReturnTransition('departed','returned',{expectedReturn:today,today,departureDate:'2026-10-02',actualReturn}).ok,false);
 }
});
test('snapshot does not mutate input or expose extra fields',()=>{
 const record=Object.freeze({...departed('2026-12-08'),syntheticMarker:'NOT_FOR_OUTPUT'});
 const records=Object.freeze([record]);
 const result=summarizeReturnOperations(records,today);
 assert.equal(result.ok,true);
 assert.equal(JSON.stringify(result).includes('NOT_FOR_OUTPUT'),false);
 assert.equal(record.status,'departed');
});
