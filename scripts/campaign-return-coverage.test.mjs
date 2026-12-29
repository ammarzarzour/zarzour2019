import test from "node:test";
import assert from "node:assert/strict";
import { campaignReturnCoverageGaps, campaignReturnWorklist, campaignReturnSummary } from "../docs/campaign-return-model.mjs";

const date = "2026-12-31";
const startDate = "2026-12-01", endDate = "2026-12-20";
const make = (id, status, service = "umrah") => ({id,reference:id,travelers:1,status,service,startDate,endDate});
const records = {
  campaigns:[{id:"c",reference:"CAMPAIGN-C",service:"umrah",channel:"offline",status:"completed",startDate,endDate,inquiries:2,qualified:2,notes:""}],
  bookings:[make("HOTEL","confirmed","hotel"),make("CANCEL","cancelled"),make("HOLD","hold"),make("DONE","completed"),make("INQUIRY","inquiry"),make("BOOK-B","in_service"),make("TRACKED","in_service")],
  links:[{bookingId:"BOOK-B",campaignId:"c"}],
  returns:[{bookingId:"TRACKED",status:"departed",departureDate:startDate,expectedReturn:endDate}]
};
test("coverage lists only active untracked bookings, not late returns", () => {
  const before = JSON.stringify(records);
  const summary = campaignReturnSummary(records,date);
  const queue = campaignReturnWorklist(records,date);
  assert.deepEqual(campaignReturnCoverageGaps(records,date),{ok:true,items:[
    {bookingReference:"BOOK-B",campaignReference:"CAMPAIGN-C",service:"umrah"},
    {bookingReference:"HOTEL",campaignReference:null,service:"hotel"}
  ]});
  assert.equal(summary.rows[0].overdue,0);
  assert.equal(summary.standalone.overdue,1);
  assert.deepEqual(queue.items.map(x => x.bookingReference),["TRACKED"]);
  assert.deepEqual(campaignReturnSummary(records,date),summary);
  assert.deepEqual(campaignReturnWorklist(records,date),queue);
  assert.equal(JSON.stringify(records),before);
  assert.deepEqual(campaignReturnCoverageGaps({...records,bookings:[...records.bookings].reverse()},date),campaignReturnCoverageGaps(records,date));
});
test("an explicit planned linked return removes the coverage gap, not by implying travel", () => {
  const input = {...records,returns:[...records.returns,{bookingId:"BOOK-B",status:"planned",departureDate:startDate,expectedReturn:endDate}]};
  assert.deepEqual(campaignReturnCoverageGaps(input,date).items.map(x=>x.bookingReference),["HOTEL"]);
  assert.deepEqual(campaignReturnWorklist(input,date).items.map(x=>x.bookingReference),["TRACKED"]);
});
test("empty and invalid input retain different states", () => {
  assert.deepEqual(campaignReturnCoverageGaps({campaigns:[],bookings:[],links:[],returns:[]},date),{ok:true,items:[]});
  assert.deepEqual(campaignReturnCoverageGaps(records,"bad"),{ok:false,reason:"invalid_input"});
  assert.deepEqual(campaignReturnCoverageGaps({...records,links:[{bookingId:"CANCEL",campaignId:"c"}]},date),{ok:false,reason:"cancelled_link"});
});

test('coverage rejects ambiguous campaign references before displaying a review list', () => {
  const input = {...records,campaigns:[...records.campaigns,{...records.campaigns[0],id:'c2',reference:' campaign-c '}]};
  assert.deepEqual(campaignReturnCoverageGaps(input,date),{ok:false,reason:'invalid_register'});
});
