import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignReturnSummary, campaignReturnWorklist, sampleReturnFollowups, saveSampleReturnFollowup } from '../docs/campaign-return-model.mjs';
const today='2026-12-31';
const emptyStandalone={activeBookings:0,activeTravelers:0,activeWithoutReturn:0,activeTravelersWithoutReturn:0,overdue:0,overdueBookedTravelers:0,dueToday:0,dueNextSevenDays:0,later:0,oneToSevenDays:0,eightToThirtyDays:0,overThirtyDays:0,bookedTravelers:{overdue:0,dueToday:0,dueNextSevenDays:0,later:0},overdueBookedTravelersBySeverity:{oneToSevenDays:0,eightToThirtyDays:0,overThirtyDays:0},returned:0};
const fixture=()=>({campaigns:[{id:'c1',reference:'DEMO-C',service:'umrah',channel:'offline',status:'completed',startDate:'2026-11-01',endDate:'2026-11-30',inquiries:2,qualified:2,notes:''}],bookings:[{id:'b1',reference:'DEMO-B1',service:'umrah',status:'in_service',travelers:3,startDate:'2026-12-01',endDate:'2026-12-20'},{id:'b2',reference:'DEMO-B2',service:'umrah',status:'confirmed',travelers:2,startDate:'2026-12-01',endDate:'2026-12-20'}],links:[{campaignId:'c1',bookingId:'b1'},{campaignId:'c1',bookingId:'b2'}],returns:[{bookingId:'b1',status:'departed',departureDate:'2026-12-01',expectedReturn:'2026-12-20'}]});
test('reconciles campaign counts without mutation',()=>{const f=fixture(),before=JSON.stringify(f);assert.deepEqual(campaignReturnSummary(f,today),{ok:true,rows:[{campaignId:'c1',bookings:2,travelers:5,untracked:1,untrackedTravelers:2,overdue:1,returned:0,dueToday:0,dueNextSevenDays:0,later:0,oneToSevenDays:0,eightToThirtyDays:1,overThirtyDays:0,bookedTravelers:{overdue:3,dueToday:0,dueNextSevenDays:0,later:0},overdueBookedTravelers:{oneToSevenDays:0,eightToThirtyDays:3,overThirtyDays:0}}],standalone:emptyStandalone});assert.equal(JSON.stringify(f),before)});
test('rejects orphan and duplicate links',()=>{for(const link of [{campaignId:'missing',bookingId:'b1'},{campaignId:'c1',bookingId:'b1'}]){const f=fixture();f.links.push(link);assert.equal(campaignReturnSummary(f,today).ok,false)}});
test('rejects duplicate return and mismatched dates',()=>{const f=fixture();f.returns.push({...f.returns[0]});assert.equal(campaignReturnSummary(f,today).ok,false);f.returns.pop();f.returns[0].expectedReturn='2026-12-21';assert.equal(campaignReturnSummary(f,today).ok,false)});
test('completed return requires valid evidence',()=>{const f=fixture();f.returns[0].status='returned';assert.equal(campaignReturnSummary(f,today).ok,false);f.returns[0].actualReturn='2026-12-20';assert.equal(campaignReturnSummary(f,today).rows[0].returned,1)});

test('malformed input fails closed',()=>{for(const input of [null,[],42,'invalid',undefined])assert.deepEqual(campaignReturnSummary(input,today),{ok:false,reason:'invalid_input'})});
test('pilgrimage campaign rejects unrelated booking services',()=>{const f=fixture();f.bookings[0].service='hajj';assert.deepEqual(campaignReturnSummary(f,today),{ok:false,reason:'service_mismatch'})});

for (const key of ['bookings', 'campaigns']) {
  test(`rejects duplicate IDs in the ${key} register`, () => {
    const f = fixture();
    f[key].push({ ...f[key][0] });
    assert.deepEqual(campaignReturnSummary(f, today), { ok: false, reason: 'invalid_register' });
  });
}

test('unconfirmed bookings cannot report actual travel',()=>{for(const status of ['inquiry','hold']){const f=fixture();f.bookings[0].status=status;assert.deepEqual(campaignReturnSummary(f,today),{ok:false,reason:'booking_not_confirmed'});f.returns[0].status='planned';assert.equal(campaignReturnSummary(f,today).ok,true)}});

test('campaign deadline buckets respect UTC boundaries and exclude planned and returned trips',()=>{
 const f=fixture(); f.bookings=[]; f.links=[]; f.returns=[];
 const cases=[['2026-11-30','departed'],['2026-12-01','departed'],['2026-12-23','departed'],['2026-12-24','departed'],['2026-12-30','departed'],['2026-12-31','departed'],['2027-01-07','departed'],['2027-01-08','departed'],['2026-12-31','planned'],['2026-12-31','returned']];
 for(const [i,[endDate,status]] of cases.entries()){
  const id='synthetic-'+i;
  f.bookings.push({id,reference:'DEMO-'+i,service:'umrah',status:'confirmed',travelers:1,startDate:'2026-11-01',endDate});
  f.links.push({campaignId:'c1',bookingId:id});
  f.returns.push({bookingId:id,status,departureDate:'2026-11-01',expectedReturn:endDate,...(status==='returned'?{actualReturn:endDate}:{})});
 }
 assert.deepEqual(campaignReturnSummary(f,today),{ok:true,rows:[{campaignId:'c1',bookings:10,travelers:10,untracked:0,untrackedTravelers:0,overdue:5,returned:1,dueToday:1,dueNextSevenDays:1,later:1,oneToSevenDays:2,eightToThirtyDays:2,overThirtyDays:1,bookedTravelers:{overdue:5,dueToday:1,dueNextSevenDays:1,later:1},overdueBookedTravelers:{oneToSevenDays:2,eightToThirtyDays:2,overThirtyDays:1}}],standalone:emptyStandalone});
});

test('counts booked travelers by deadline separately from overdue booking records',()=>{
 const f=fixture();
 const cases=[[4,'2026-12-31','departed'],[5,'2027-01-07','departed'],[6,'2027-01-08','departed'],[7,'2027-01-01','planned'],[8,'2026-12-29','returned'],[9,'2026-12-30','follow_up']];
 for(const [travelers,endDate,status] of cases){
  const id='weighted-'+travelers,startDate='2026-12-01';
  f.bookings.push({id,reference:'DEMO-'+travelers,service:'umrah',status:'confirmed',travelers,startDate,endDate});
  f.links.push({campaignId:'c1',bookingId:id});
  f.returns.push({bookingId:id,status,departureDate:startDate,expectedReturn:endDate,...(status==='returned'?{actualReturn:endDate}:{})});
 }
 const result=campaignReturnSummary(f,today);
 assert.equal(result.ok,true);
 const [row]=result.rows;
 assert.deepEqual(row.bookedTravelers,{overdue:12,dueToday:4,dueNextSevenDays:5,later:6});
 assert.equal(row.overdue,2);
 assert.equal(row.untracked,1);
});

test('counts untracked booked travelers without treating them as overdue',()=>{
 const f=fixture(); f.bookings[1].travelers=3;
 f.bookings.push({...f.bookings[1],id:'b3',reference:'DEMO-B3',travelers:4});
 f.links.push({campaignId:'c1',bookingId:'b3'});
 const result=campaignReturnSummary(f,today); assert.equal(result.ok,true);
 const [row]=result.rows; assert.equal(row.untracked,2); assert.equal(row.untrackedTravelers,7); assert.equal(row.bookedTravelers.overdue,3);
});

test('counts booked travelers in overdue age tiers without counting due, closed or untracked bookings',()=>{
 const f=fixture(); f.bookings=[]; f.links=[]; f.returns=[];
 const cases=[[1,'2026-12-30','departed'],[2,'2026-12-24','departed'],[3,'2026-12-23','departed'],[2,'2026-12-01','departed'],[7,'2026-11-30','follow_up'],[11,'2026-12-31','departed'],[13,'2026-12-30','planned'],[17,'2026-12-30','returned'],[19,'2026-12-30',null]];
 for(const [i,[travelers,endDate,status]] of cases.entries()){
  const id='tier-'+i,startDate='2026-11-01';
  f.bookings.push({id,reference:'DEMO-TIER-'+i,service:'umrah',status:'confirmed',travelers,startDate,endDate});
  f.links.push({campaignId:'c1',bookingId:id});
  if(status) f.returns.push({bookingId:id,status,departureDate:startDate,expectedReturn:endDate,...(status==='returned'?{actualReturn:endDate}:{})});
 }
 const result=campaignReturnSummary(f,today);
 assert.equal(result.ok,true);
 const [row]=result.rows;
 assert.deepEqual(row.overdueBookedTravelers,{oneToSevenDays:3,eightToThirtyDays:5,overThirtyDays:7});
 assert.equal(row.bookedTravelers.overdue,15);
 assert.equal(row.overdue,5);
 assert.equal(row.untrackedTravelers,19);
});

const standaloneFixture=()=>{
 const f=fixture();
 const booking=(id,service,status,travelers)=>({...f.bookings[0],id,reference:'DEMO-'+id,service,status,travelers});
 f.bookings.push(booking('flight','flight','in_service',4),booking('hotel','hotel','confirmed',2));
 for(const status of ['cancelled','inquiry','hold','completed']) f.bookings.push(booking(status,'tour',status,7));
 f.returns.push({...f.returns[0],bookingId:'flight'});
 return f;
};
const activeStandalone={activeBookings:2,activeTravelers:6,activeWithoutReturn:1,activeTravelersWithoutReturn:2,overdue:1,overdueBookedTravelers:4,dueToday:0,dueNextSevenDays:0,later:0,oneToSevenDays:0,eightToThirtyDays:1,overThirtyDays:0,bookedTravelers:{overdue:4,dueToday:0,dueNextSevenDays:0,later:0},overdueBookedTravelersBySeverity:{oneToSevenDays:0,eightToThirtyDays:4,overThirtyDays:0},returned:0};
test('standalone counts are separate and do not infer a hotel return from checkout',()=>{
 const f=standaloneFixture(),before=JSON.stringify(f);
 const result=campaignReturnSummary(f,today);
 assert.deepEqual(result.standalone,activeStandalone);
 assert.deepEqual(result.rows,campaignReturnSummary(fixture(),today).rows);
 assert.equal(JSON.stringify(f),before);
});
test('completed standalone return evidence is retained outside active totals',()=>{
 const f=standaloneFixture();
 f.returns.push({...f.returns[0],bookingId:'completed',status:'returned',actualReturn:'2026-12-20'});
 assert.deepEqual(campaignReturnSummary(f,today).standalone,{...activeStandalone,returned:1});
});
test('standalone return records reject orphan, duplicate, cancelled and invalid evidence',()=>{
 for(const [changes,reason] of [
  [{bookingId:'missing'},'invalid_return_link'],[{bookingId:'flight'},'invalid_return_link'],
  [{bookingId:'cancelled'},'invalid_return_link'],[{bookingId:'hold',status:'planned'},'booking_not_confirmed'],
  [{expectedReturn:'2026-12-21'},'date_mismatch'],[{status:'returned'},'invalid_return']
 ]){
  const f=standaloneFixture();
  f.returns.push({...f.returns[0],bookingId:'hotel',...changes});
  assert.deepEqual(campaignReturnSummary(f,today),{ok:false,reason});
 }
});
test('linking a booking moves it out of standalone counts and standalone can run without campaigns',()=>{
 const f=standaloneFixture();
 f.campaigns[0].service='travel';
 f.bookings=f.bookings.filter(booking=>!['b1','b2'].includes(booking.id));
 f.links=[{campaignId:'c1',bookingId:'flight'}];
 f.returns=f.returns.filter(record=>record.bookingId==='flight');
 const result=campaignReturnSummary(f,today);
 assert.equal(result.ok,true);
 assert.equal(result.rows[0].bookedTravelers.overdue,4);
 assert.equal(result.rows[0].bookings,1);
 assert.equal(result.standalone.overdueBookedTravelers,0);
 assert.equal(result.standalone.activeBookings,1);
 assert.equal(result.standalone.activeTravelers,2);
 f.campaigns=[]; f.links=[];
 assert.equal(campaignReturnSummary(f,'2026-12-20').standalone.overdue,0);
 assert.equal(campaignReturnSummary(f,'2026-12-21').standalone.overdue,1);
});

test('standalone deadlines use booked headcounts and exclude campaign bookings',()=>{
 const f=standaloneFixture();
 for(const [id,endDate,travelers] of [['today',today,3],['week','2027-01-07',5],['later','2027-01-08',7]]){
  f.bookings.push({...f.bookings[0],id,reference:'DEMO-'+id,service:'flight',endDate,travelers});
  f.returns.push({...f.returns[0],bookingId:id,expectedReturn:endDate});
 }
 const r=campaignReturnSummary(f,today); assert.equal(r.ok,true);
 assert.deepEqual(r.standalone.bookedTravelers,{overdue:4,dueToday:3,dueNextSevenDays:5,later:7});
 assert.equal(r.standalone.dueToday,1); assert.equal(r.standalone.dueNextSevenDays,1); assert.equal(r.standalone.later,1);
 assert.equal(r.rows[0].bookedTravelers.overdue,3);
});

test('unified worklist orders explicit overdue and due-today records from both sources', () => {
  const f = standaloneFixture();
  const add = (id, endDate, status, travelers) => {
    f.bookings.push({...f.bookings[0], id, reference:'DEMO-'+id, service:'flight', endDate, travelers});
    f.returns.push({...f.returns[0], bookingId:id, expectedReturn:endDate, status,
      ...(status === 'returned' ? {actualReturn:endDate} : {})});
  };
  add('today', today, 'departed', 5);
  add('future', '2027-01-02', 'departed', 6);
  add('planned', '2026-12-19', 'planned', 7);
  add('returned', '2026-12-18', 'returned', 8);
  add('old', '2026-12-17', 'follow_up', 9);
  f.bookings[0].notes = 'Never expose this text';
  const before = JSON.stringify(f);
  const result = campaignReturnWorklist(f, today);
  assert.equal(result.ok, true);
  assert.equal(result.asOfDate, today);
  assert.deepEqual(result.items.map(x => [x.bookingId,x.campaignReference,x.daysOverdue,x.bookedTravelers,x.timing]), [
    ['old',null,14,9,'overdue'], ['b1','DEMO-C',11,3,'overdue'],
    ['flight',null,11,4,'overdue'], ['today',null,0,5,'due_today']
  ]);
  assert.equal(result.items[0].returnStatus,'follow_up');
  assert.equal(JSON.stringify(result).includes('Never expose'),false);
  assert.equal(JSON.stringify(f),before);
  f.bookings.reverse(); f.returns.reverse(); f.links.reverse();
  assert.deepEqual(campaignReturnWorklist(f,today),result);
});
test('unified worklist rejects duplicate links or evidence, and invalid evidence on excluded rows', () => {
  const f = fixture();
  f.links.push({...f.links[0]});
  assert.deepEqual(campaignReturnWorklist(f,today),{ok:false,reason:'invalid_link'});
  f.links.pop();
  f.returns.push({...f.returns[0]});
  assert.deepEqual(campaignReturnWorklist(f,today),{ok:false,reason:'invalid_return_link'});
  f.returns.pop();
  f.returns[0].status = 'returned';
  assert.deepEqual(campaignReturnWorklist(f,today),{ok:false,reason:'invalid_return'});
});
test('unified worklist rejects duplicate booking references rather than dropping a booking', () => {
  const f = standaloneFixture();
  f.bookings.find(x => x.id === 'flight').reference = 'DEMO-B1';
  assert.deepEqual(campaignReturnWorklist(f,today),{ok:false,reason:'invalid_register'});
});
test('unified worklist observes the explicit UTC review date', () => {
  const f = fixture();
  assert.deepEqual(campaignReturnWorklist(f,'2026-12-19').items,[]);
  assert.equal(campaignReturnWorklist(f,'2026-12-20').items[0].daysOverdue,0);
  assert.equal(campaignReturnWorklist(f,'2026-12-21').items[0].daysOverdue,1);
});

test('followup persists through serialized reload without mutating totals or another booking', () => {
  const f = fixture();
  f.returns.push({bookingId:'b2',status:'departed',departureDate:'2026-12-01',expectedReturn:'2026-12-20'});
  const before = JSON.stringify(f), original = campaignReturnSummary(f,today);
  const save = saveSampleReturnFollowup(f,today,null,'b1','response_received');
  assert.equal(save.ok,true);
  const list = sampleReturnFollowups(f,today,save.serialized).items;
  assert.deepEqual(list.find(row=>row.bookingId==='b1').followup,{outcome:'response_received',recordedOn:today});
  assert.equal(list.find(row=>row.bookingId==='b1').returnStatus,'departed');
  assert.equal(list.find(row=>row.bookingId==='b2').followup,null);
  assert.deepEqual(campaignReturnSummary(f,today),original);
  assert.equal(JSON.stringify(f),before);
});
test('followup rejects inferred returns and an outcome claiming confirmation', () => {
  const f=fixture();
  assert.deepEqual(saveSampleReturnFollowup(f,today,null,'b2','needs_review'),{ok:false,reason:'not_on_worklist'});
  assert.deepEqual(saveSampleReturnFollowup(f,today,null,'b1','returned'),{ok:false,reason:'invalid_outcome'});
  f.returns[0].status = 'returned';
  f.returns[0].actualReturn = '2026-12-20';
  assert.deepEqual(saveSampleReturnFollowup(f,today,null,'b1','needs_review'),{ok:false,reason:'not_on_worklist'});
});
test('earlier review dates hide later outcomes and do not overwrite them', () => {
  const f = fixture();
  const saved = saveSampleReturnFollowup(f,today,null,'b1','needs_review').serialized;
  assert.equal(sampleReturnFollowups(f,'2026-12-20',saved).items[0].followup,null);
  assert.deepEqual(saveSampleReturnFollowup(f,'2026-12-20',saved,'b1','attempted_no_reply'),{ok:false,reason:'newer_followup_exists'});
  assert.equal(sampleReturnFollowups(f,today,saved).items[0].followup.outcome,'needs_review');
});
test('malformed storage and itinerary changes do not assign a prior outcome', () => {
  const f=fixture();
  const saved=saveSampleReturnFollowup(f,today,null,'b1','attempted_no_reply').serialized;
  assert.equal(sampleReturnFollowups(f,today,'{').items[0].followup,null);
  const row=JSON.parse(saved).entries[0];
  assert.equal(sampleReturnFollowups(f,today,JSON.stringify([row,row])).items[0].followup,null);
  f.bookings[0].endDate = '2026-12-21';
  f.returns[0].expectedReturn = '2026-12-21';
  assert.equal(sampleReturnFollowups(f,today,saved).items[0].followup,null);
});

test('bad sample storage cannot be silently replaced', () => {
  const f=fixture();
  const valid=saveSampleReturnFollowup(f,today,null,'b1','needs_review').serialized;
  const row=JSON.parse(valid).entries[0];
  for (const raw of ['{','null',JSON.stringify([row,row]),JSON.stringify([{...row,outcome:'returned'}])]) {
    const read=sampleReturnFollowups(f,today,raw);
    assert.equal(read.storageValid,false);
    assert.equal(read.items[0].followup,null);
    assert.deepEqual(saveSampleReturnFollowup(f,today,raw,'b1','response_received'),{ok:false,reason:'invalid_storage'});
  }
});

test('reads legacy data and preserves it when appending',()=>{
 const f=fixture(), d1='2026-12-20', d2='2026-12-21';
 const legacy=JSON.stringify([{bookingId:'b1',bookingReference:'DEMO-B1',expectedReturn:d1,recordedOn:d1,outcome:'attempted_no_reply'}]);
 const before=sampleReturnFollowups(f,d1,legacy);
 assert.deepEqual(before.items[0].followupHistory,[{recordedOn:d1,outcome:'attempted_no_reply'}]);
 const saved=saveSampleReturnFollowup(f,d2,legacy,'b1','response_received');
 assert.equal(JSON.parse(saved.serialized).version,2);
 const view=sampleReturnFollowups(f,d2,saved.serialized).items[0];
 assert.deepEqual(view.followupHistory,[{recordedOn:d1,outcome:'attempted_no_reply'},{recordedOn:d2,outcome:'response_received'}]);
 assert.deepEqual(view.followup,view.followupHistory.at(-1));
 assert.equal(view.returnStatus,'departed');
 assert.deepEqual(sampleReturnFollowups(f,d1,saved.serialized).items[0].followupHistory,before.items[0].followupHistory);
});
test('same-day events keep append order, apart from other bookings',()=>{
 const f=fixture();
 f.returns.push({bookingId:'b2',status:'departed',departureDate:'2026-12-01',expectedReturn:'2026-12-20'});
 let raw=null;
 for(const [id,outcome] of [['b1','attempted_no_reply'],['b2','needs_review'],['b1','response_received']])
  raw=saveSampleReturnFollowup(f,today,raw,id,outcome).serialized;
 const [a,b]=sampleReturnFollowups(f,today,raw).items;
 assert.deepEqual(a.followupHistory.map(x=>x.outcome),['attempted_no_reply','response_received']);
 assert.deepEqual(b.followupHistory.map(x=>x.outcome),['needs_review']);
});
test('rejects invalid v2 history and unknown storage version instead of replacing it',()=>{
 const f=fixture(), row={bookingId:'b1',bookingReference:'DEMO-B1',expectedReturn:'2026-12-20',recordedOn:today,outcome:'needs_review'};
 for (const data of [{version:3,entries:[]},{version:2,entries:[row,{...row,recordedOn:'2026-12-22'}]},{version:2,entries:[{...row,outcome:'returned'}]}]) {
  const raw=JSON.stringify(data);
  const view=sampleReturnFollowups(f,today,raw);
  assert.equal(view.storageValid,false);
  assert.deepEqual(view.items[0].followupHistory,[]);
  assert.deepEqual(saveSampleReturnFollowup(f,today,raw,'b1','response_received'),{ok:false,reason:'invalid_storage'});
 }
});

// A restored campaign register can contain two IDs for the same displayed
// reference, even though the campaign editor rejects such a duplicate.
// Do not report two ambiguous campaigns or attribute their returns separately.
test('duplicate campaign references fail reconciliation regardless of case and spacing', () => {
  const f = fixture();
  f.campaigns.push({...f.campaigns[0],id:'c2',reference:' demo-c '});
  f.links[1].campaignId = 'c2';
  const before = JSON.stringify(f);
  assert.deepEqual(campaignReturnSummary(f,today),{ok:false,reason:'invalid_register'});
  assert.deepEqual(campaignReturnWorklist(f,today),{ok:false,reason:'invalid_register'});
  assert.deepEqual(sampleReturnFollowups(f,today,null),{ok:false,reason:'invalid_register'});
  assert.equal(JSON.stringify(f),before);
});
test('different campaign references remain separate', () => {
  const f = fixture();
  f.campaigns.push({...f.campaigns[0],id:'c2',reference:'DEMO-C2'});
  f.links[1].campaignId = 'c2';
  const result = campaignReturnSummary(f,today);
  assert.equal(result.ok,true);
  assert.deepEqual(result.rows.map(r=>[r.campaignId,r.bookings,r.travelers,r.overdue]),[
    ['c1',1,3,1],['c2',1,2,0]
  ]);
});
