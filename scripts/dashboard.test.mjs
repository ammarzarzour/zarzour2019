import test from "node:test";
import assert from "node:assert/strict";

test("preserves storage failures through summary and forces attention", () => {
 const result = summarizeModules([{id:"contracts",href:"contracts.html",total:0,alerts:0,ready:9,unavailable:true}]);
 assert.equal(result.modules[0].unavailable,true);
 assert.equal(result.modules[0].health,"attention");
 assert.equal(result.totals.alerts,1);
 assert.equal(result.totals.ready,0);
});
test("does not treat string failure flags as storage errors", () => {
 const result=normalizeSnapshot({id:"contracts",href:"contracts.html",total:1,alerts:0,ready:1,unavailable:"false"});
 assert.equal(Object.hasOwn(result,"unavailable"),false);
 assert.equal(result.ready,1);
});
import { moduleHealth, normalizeSnapshot, summarizeModules, contractSnapshot, readDashboardModule } from "../docs/dashboard-model.mjs";

test("normalizes positive integer counters and rejects unsafe links", () => {
  assert.deepEqual(normalizeSnapshot({ id: "customers", total: "4.9", alerts: -3, ready: 2, href: "https://bad.example/" }), { id: "customers", total: 4, alerts: 0, ready: 2, href: "#" });
});

test("rejects unknown modules", () => assert.equal(normalizeSnapshot({ id: "soft-projects" }), null));

test("marks attention before active and empty", () => {
  assert.equal(moduleHealth({ total: 4, alerts: 1 }), "attention");
  assert.equal(moduleHealth({ total: 4, alerts: 0 }), "active");
  assert.equal(moduleHealth({ total: 0, alerts: 0 }), "empty");
});

test("summarizes, deduplicates and prioritizes alerts", () => {
  const result = summarizeModules([
    { id: "customers", total: 5, alerts: 1, ready: 2, href: "customers.html" },
    { id: "operations", total: 2, alerts: 3, ready: 1, href: "operations.html" },
    { id: "customers", total: 99, alerts: 99, ready: 99, href: "customers.html" },
    { id: "directory", total: 0, alerts: 0, ready: 0, href: "directory.html" }
  ]);
  assert.deepEqual(result.totals, { modules: 3, active: 2, records: 7, alerts: 4, ready: 3 });
  assert.deepEqual(result.modules.map(item => item.id), ["operations", "customers", "directory"]);
});


test("contract dashboard counts overlapping alerts once and excludes expired readiness",()=>{
 const base={type:"partner",status:"active",penaltyReviewed:true,endDate:"2026-12-20"};
 const items=[base,{...base,endDate:"2026-11-08",penaltyReviewed:false},{...base,endDate:"2026-11-08"},{...base,endDate:"2026-11-09"},{...base,status:"approved",penaltyReviewed:false},{...base,status:"completed",endDate:"2026-11-01"},{...base,endDate:""}];
 assert.deepEqual(contractSnapshot(items,"2026-11-09"),{total:7,alerts:4,ready:3});
});
test("contract alert window includes day thirty and excludes later dates",()=>{
 const base={type:"partner",status:"active",penaltyReviewed:true};
 assert.deepEqual(contractSnapshot([{...base,endDate:"2026-12-09"},{...base,endDate:"2026-12-10"}],"2026-11-09"),{total:2,alerts:1,ready:2});
});

const definition={id:"contracts",key:"test-records",href:"contracts.html",safe:items=>items,metrics:items=>({total:items.length,alerts:0,ready:items.length})};
test("missing storage is empty while malformed storage requires attention",()=>{
 assert.equal(readDashboardModule(definition,{getItem:()=>null}).total,0);
 for(const raw of ["", "{", "null", "{}", "42", '"text"']){
  const result=readDashboardModule(definition,{getItem:()=>raw});
  assert.equal(result.unavailable,true);
  assert.equal(result.alerts,1);
  assert.equal(result.ready,0);
 }
});
test("storage access failures are isolated from healthy modules",()=>{
 const failed=readDashboardModule(definition,{getItem:()=>{throw Error("blocked")}});
 const healthy=readDashboardModule({...definition,id:"customers",href:"customers.html"},{getItem:()=>'[{"id":"synthetic"}]'});
 const summary=summarizeModules([failed,healthy]);
 assert.equal(summary.totals.records,1);
 assert.equal(summary.totals.alerts,1);
 assert.equal(summary.modules.find(item=>item.id==="customers").health,"active");
});

test("partially invalid storage is visible and cannot claim complete readiness",()=>{
 const def={...definition,safe:items=>items.filter(x=>x&&x.valid===true)};
 const result=readDashboardModule(def,{getItem:()=>'[{"valid":true},null,{"valid":false}]'});
 assert.equal(result.total,1);assert.equal(result.discarded,2);assert.equal(result.alerts,1);assert.equal(result.ready,0);
 const summary=summarizeModules([result]);assert.equal(summary.modules[0].discarded,2);
 assert.equal(summary.modules[0].health,"attention");assert.equal(summary.totals.ready,0);
 assert.equal(Object.hasOwn(result,"unavailable"),false);
 const healthy=readDashboardModule(def,{getItem:()=>'[{"valid":true}]'});
 assert.equal(Object.hasOwn(healthy,"discarded"),false);assert.equal(healthy.ready,1);
});
test("discarded record warning adds to operational alerts",()=>{
 const def={...definition,safe:()=>[],metrics:()=>({total:0,alerts:3,ready:2})};
 const result=readDashboardModule(def,{getItem:()=>'[null]'});
 assert.equal(result.alerts,4);assert.equal(result.ready,0);
});

import {readFileSync} from "node:fs";
import vm from "node:vm";
test("dashboard updates for related storage and language changes only",()=>{
 const source=readFileSync(new URL("../docs/dashboard.mjs",import.meta.url),"utf8");
 const listener=source.slice(source.indexOf('window.addEventListener("storage"'));
 assert.ok(listener.startsWith('window.addEventListener("storage"'));
 let handler,rendered=0,saved="en";
 const localStorage={getItem:()=>saved};
 const context=vm.createContext({window:{addEventListener:(name,fn)=>{assert.equal(name,"storage");handler=fn}},localStorage,navigator:{language:"ar-SY"},definitions:[{key:"contract-key"}],render:()=>rendered++});
 vm.runInContext('let lang="ar";'+listener,context);
 handler({key:"other-project",storageArea:localStorage});assert.equal(rendered,0);
 handler({key:"contract-key",storageArea:{}});assert.equal(rendered,0);
 handler({key:"contract-key",storageArea:localStorage});assert.equal(rendered,1);
 handler({key:"zarzour-language",storageArea:localStorage});assert.equal(rendered,2);assert.equal(vm.runInContext("lang",context),"en");
 saved=null;handler({key:null,storageArea:localStorage});assert.equal(rendered,3);assert.equal(vm.runInContext("lang",context),"ar");
 saved="invalid";handler({key:"zarzour-language",storageArea:localStorage});assert.equal(vm.runInContext("lang",context),"ar");
 localStorage.getItem=()=>{throw Error("blocked")};handler({key:"zarzour-language",storageArea:localStorage});assert.equal(vm.runInContext("lang",context),"ar");
});

import {campaignReturnSummary,campaignReturnCoverageGaps,sampleReturnFollowups,saveSampleReturnFollowup,RETURN_FOLLOWUP_KEY,RETURN_FOLLOWUP_OUTCOMES} from "../docs/campaign-return-model.mjs";
import {bookingServices} from "../docs/bookings-model.mjs";
test("return coverage filters visible sample bookings by service without changing summaries",()=>{
 const source=readFileSync(new URL("../docs/dashboard.mjs",import.meta.url),"utf8");
 const html=readFileSync(new URL("../docs/dashboard.html",import.meta.url),"utf8");
 const start=source.indexOf("const campaignDemo ="),end=source.indexOf("function renderReturnDemo()",start);
 assert.ok(start>=0&&end>start);
 const node=()=>({children:[],textContent:"",hidden:false,append(...values){this.children.push(...values)},replaceChildren(){this.children=[]}});
 const ids=new Map(["return-coverage","return-coverage-rows","return-coverage-table","return-coverage-status","return-coverage-service-filter","return-coverage-export","campaign-return-demo"].map(id=>[id,node()]));
 const filter=ids.get("return-coverage-service-filter");
 filter.value="all";
 const context=vm.createContext({campaignReturnSummary,campaignReturnCoverageGaps,document:{getElementById:id=>ids.get(id),createElement:node}});
 vm.runInContext(source.slice(start,end),context);
 const render=(date,ar)=>vm.runInContext(`renderReturnCoverage(${JSON.stringify(date)},${ar})`,context);
 const rows=()=>ids.get("return-coverage-rows").children.map(row=>row.children.map(cell=>cell.textContent));
 for(const lang of ["en","ar"]){
  const keys=vm.runInContext(`Object.keys(returnCoverageServiceLabels.${lang}).sort()`,context);
  assert.deepEqual(Array.from(keys),Array.from(bookingServices).sort());
 }
 render("2026-12-31",false);
 assert.deepEqual(rows(),[["DEMO-B2","DEMO-C","Umrah"],["DEMO-HOTEL","Standalone","Hotel"]]);
 render("2026-12-31",true);
 assert.deepEqual(rows(),[["DEMO-B2","DEMO-C","عمرة"],["DEMO-HOTEL","خارج الحملات","فندق"]]);
 render("",true);
 assert.equal(ids.get("return-coverage-table").hidden,true);
 assert.deepEqual(rows(),[]);
 render("2026-12-31",false);
 assert.equal(ids.get("return-coverage-table").hidden,false);
 assert.equal(rows()[1][2],"Hotel");
 const summary=()=>{vm.runInContext('renderCampaignReturnDemo("2026-12-31",false)',context);return ids.get("campaign-return-demo").textContent};
 const baseline=summary();
 filter.value="umrah";
 render("2026-12-31",false);
 assert.deepEqual(rows(),[["DEMO-B2","DEMO-C","Umrah"]]);
 assert.equal(ids.get("return-coverage-status").textContent,"Showing 1 of 2 bookings");
 render("2026-12-31",true);
 assert.deepEqual(rows(),[["DEMO-B2","DEMO-C","عمرة"]]);
 assert.equal(filter.value,"umrah");
 render("",true);
 assert.equal(filter.disabled,true);
 render("2026-12-30",true);
 assert.equal(filter.disabled,false);
 assert.equal(filter.value,"umrah");
 assert.deepEqual(rows(),[["DEMO-B2","DEMO-C","عمرة"]]);
 filter.value="hotel";
 render("2026-12-31",true);
 assert.deepEqual(rows(),[["DEMO-HOTEL","خارج الحملات","فندق"]]);
 filter.value="flight";
 render("2026-12-31",false);
 assert.deepEqual(rows(),[]);
 assert.equal(ids.get("return-coverage-table").hidden,true);
 assert.match(ids.get("return-coverage-status").textContent,/No sample bookings of this service type/);
 filter.value="all";
 render("2026-12-31",false);
 assert.equal(rows().length,2);
 assert.equal(summary(),baseline);
 const select=html.match(/<select id="return-coverage-service-filter">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]+)" data-ar="([^"]+)" data-en="([^"]+)">/g)].slice(1).map(match=>match.slice(1)),bookingServices.map(value=>[
  value,
  vm.runInContext(`returnCoverageServiceLabels.ar[${JSON.stringify(value)}]`,context),
  vm.runInContext(`returnCoverageServiceLabels.en[${JSON.stringify(value)}]`,context)
 ]));
 assert.match(html,/<label for="return-coverage-service-filter"/);
 assert.match(source,/getElementById\("return-coverage-service-filter"\)\.addEventListener\("change", \(\) =>\s*renderReturnCoverage\(/);
 assert.match(html,/<th scope="col" data-ar="نوع الخدمة" data-en="Service type">نوع الخدمة<\/th>/);
});

test("sample coverage CSV downloads exactly the visible review rows and no empty file",()=>{
 const source=readFileSync(new URL("../docs/dashboard.mjs",import.meta.url),"utf8");
 const html=readFileSync(new URL("../docs/dashboard.html",import.meta.url),"utf8");
 const start=source.indexOf("const campaignDemo ="),end=source.indexOf("function renderReturnDemo()",start);
 const transfers=[],urls=new Map(),revoked=[];
 const node=()=>({children:[],textContent:"",append(...values){this.children.push(...values)},replaceChildren(){this.children=[]},remove(){this.removed=true},click(){transfers.push({link:this,blob:urls.get(this.href)})}});
 const ids=new Map(["return-coverage","return-coverage-rows","return-coverage-table","return-coverage-status","return-coverage-service-filter","return-coverage-export","return-demo-date"].map(id=>[id,node()]));
 const button=ids.get("return-coverage-export");
 button.addEventListener=(event,listener)=>{assert.equal(event,"click");button.click=listener};
 const filter=ids.get("return-coverage-service-filter"),date=ids.get("return-demo-date");
 const document={body:node(),getElementById:id=>ids.get(id),createElement:node};
 const context=vm.createContext({campaignReturnCoverageGaps,document,Blob:class {constructor(parts,options){this.text=parts.join("");this.type=options.type}},URL:{
  createObjectURL(blob){const url="blob:fixture-"+urls.size;urls.set(url,blob);return url},
  revokeObjectURL(url){revoked.push(url)}
 },setTimeout(fn){fn()}});
 vm.runInContext(source.slice(start,end),context);
 const registration=source.match(/document\.getElementById\("return-coverage-export"\)\.addEventListener\("click", \(\) =>\s*downloadReturnCoverage\([^\n]+\);/);
 assert.ok(registration);
 vm.runInContext('let lang = "ar";\n'+ registration[0],context);
 assert.match(html,/<button id="return-coverage-export" type="button" disabled data-ar="[^"]+" data-en="[^"]+">/);
 function draw(service,language,selectedDate="2026-12-31"){
  filter.value=service;date.value=selectedDate;
  vm.runInContext('lang = '+JSON.stringify(language)+'; renderReturnCoverage(document.getElementById("return-demo-date").value,lang === "ar")',context);
 }
 function verify(service,language,header,rows){
  draw(service,language);
  assert.equal(button.disabled,false);
  assert.deepEqual(ids.get("return-coverage-rows").children.map(row=>row.children.map(cell=>cell.textContent)),rows);
  button.click();
  const {link,blob}=transfers.at(-1);
  assert.equal(link.download,"zarzour-sample-return-review-2026-12-31-"+language+".csv");
  assert.equal(link.removed,true);
  assert.equal(revoked.at(-1),link.href);
  assert.equal(blob.type,"text/csv;charset=utf-8");
  assert.equal(blob.text,"\uFEFF"+[header,...rows].map(row=>row.map(cell=>'"'+cell+'"').join(",")).join("\r\n")+"\r\n");
 }
 const en=["Booking reference","Campaign","Service type"],ar=["مرجع الحجز","الحملة","نوع الخدمة"];
 verify("all","en",en,[["DEMO-B2","DEMO-C","Umrah"],["DEMO-HOTEL","Standalone","Hotel"]]);
 verify("umrah","ar",ar,[["DEMO-B2","DEMO-C","عمرة"]]);
 verify("hotel","ar",ar,[["DEMO-HOTEL","خارج الحملات","فندق"]]);
 draw("flight","en");assert.equal(button.disabled,true);button.click();
 draw("all","ar","");assert.equal(button.disabled,true);button.click();
 assert.equal(transfers.length,3);
 draw("all","ar");assert.equal(button.disabled,false);
 const escaped=vm.runInContext("returnCoverageCsv([[\" =1\",\"He said \\\"hello\\\"\",\"a,b\"]],false)",context);
 assert.ok(escaped.endsWith("\"' =1\",\"He said \"\"hello\"\"\",\"a,b\"\r\n"));
});

test("return demo separates booking and booked-traveler counts in both languages",()=>{
 const source=readFileSync(new URL("../docs/dashboard.mjs",import.meta.url),"utf8");
 const start=source.indexOf("const campaignDemo ="),end=source.indexOf("function renderReturnDemo()",start);
 assert.ok(start>=0&&end>start);
 const output={textContent:""},context=vm.createContext({campaignReturnSummary,document:{getElementById:id=>{assert.equal(id,"campaign-return-demo");return output}}});
 vm.runInContext(source.slice(start,end),context);
 vm.runInContext('renderCampaignReturnDemo("2026-12-31",true)',context);
 assert.match(output.textContent,/الحجوزات المتأخرة 1.*المسافرون المسجّلون في تلك الحجوزات 3.*حجوزات بلا سجل عودة 1/);
 assert.match(output.textContent,/حجوزات مؤكّدة أو قيد التنفيذ 5.*المسافرون المسجّلون فيها 21.*حجوزات منها بلا سجل عودة 1.*سجلات العودة المتأخرة 1.*الحجوزات ذات العودة المتأخرة 4/);
 vm.runInContext('renderCampaignReturnDemo("2026-12-31",false)',context);
 assert.match(output.textContent,/Overdue bookings 1.*Travelers booked on overdue bookings 3.*Bookings without a return record 1/);
 assert.match(output.textContent,/Confirmed or in service 5.*Travelers booked 21.*Active bookings without a return record 1.*Overdue return records 1.*Travelers booked on overdue returns 4/);
 vm.runInContext('renderCampaignReturnDemo("2026-12-20",false)',context);
 assert.match(output.textContent,/Confirmed or in service 5.*Travelers booked 21.*Overdue return records 0.*Travelers booked on overdue returns 0/);
 assert.match(output.textContent,/Overdue bookings 0.*Travelers booked on overdue bookings 0/);
 for(const [date,one,mid,long] of [["2026-12-20",0,0,0],["2026-12-21",3,0,0],["2026-12-31",0,3,0],["2027-01-19",0,3,0],["2027-01-20",0,0,3]]){
  vm.runInContext(`renderCampaignReturnDemo("${date}",false)`,context);
  assert.ok(output.textContent.includes(`Booked travelers by days overdue: 1–7 days: ${one}; 8–30 days: ${mid}; over 30 days: ${long}.`));
  vm.runInContext(`renderCampaignReturnDemo("${date}",true)`,context);
  assert.ok(output.textContent.includes(`المسافرون المسجّلون حسب مدة تأخر حجوزاتهم: ١–٧ أيام: ${one}؛ ٨–٣٠ يوماً: ${mid}؛ أكثر من ٣٠ يوماً: ${long}.`));
 }
 const dates=[
  ["2026-12-31",["1 / 3","1 / 5","1 / 7"],["0 / 0","1 / 4","0 / 0"]],
  ["2027-01-01",["0 / 0","2 / 12","0 / 0"],["1 / 3","1 / 4","0 / 0"]],
  ["2027-01-20",["0 / 0","0 / 0","0 / 0"],["0 / 0","3 / 15","1 / 4"]]
 ];
 for(const [date,[today,soon,later],[recent,mid,long]] of dates){
  vm.runInContext(`renderCampaignReturnDemo("${date}",false)`,context);
  assert.ok(output.textContent.includes(`Standalone returns (records / booked travelers): Due today: ${today}; Next 7 days: ${soon}; Later: ${later}. By days overdue: 1–7 days: ${recent}; 8–30 days: ${mid}; Over 30 days: ${long}.`));
  vm.runInContext(`renderCampaignReturnDemo("${date}",true)`,context);
  assert.ok(output.textContent.includes(`عودة الحجوزات خارج الحملات (سجلات / مسافرون مسجّلون): تستحق اليوم: ${today}؛ خلال الأيام السبعة المقبلة: ${soon}؛ بعد ذلك: ${later}. حسب مدة التأخر: ١–٧ أيام: ${recent}؛ ٨–٣٠ يوماً: ${mid}؛ أكثر من ٣٠ يوماً: ${long}.`));
 }
 vm.runInContext('renderCampaignReturnDemo("",false)',context);
 assert.equal(output.textContent,"");
});

test("return worklist renders mixed fictional rows, an empty state and no stale rows",()=>{
 const source=readFileSync(new URL("../docs/dashboard.mjs",import.meta.url),"utf8");
 const start=source.indexOf("const campaignDemo ="),end=source.indexOf("function renderReturnDemo()",start);
 assert.ok(start>=0&&end>start);
 const node=()=>({children:[],dataset:{},value:"",textContent:"",hidden:false,focus(){this.focused=true},append(...values){this.children.push(...values)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(type,fn){this[type]=fn}});
 const ids=new Map(["return-worklist","return-worklist-table","return-worklist-rows","return-worklist-empty","return-worklist-warning","return-worklist-filter","return-worklist-campaign-filter","return-worklist-timing-filter","return-worklist-count","campaign-return-demo"].map(id=>[id,node()]));
 let stored=null, cannotWrite=false, cannotRead=false;
 const storage={getItem(key){assert.equal(key,RETURN_FOLLOWUP_KEY);if(cannotRead)throw Error("blocked");return stored},setItem(key,value){assert.equal(key,RETURN_FOLLOWUP_KEY);if(cannotWrite)throw Error("quota");stored=value}};
 const context=vm.createContext({campaignReturnSummary,sampleReturnFollowups,saveSampleReturnFollowup,RETURN_FOLLOWUP_KEY,RETURN_FOLLOWUP_OUTCOMES,localStorage:storage,document:{getElementById:id=>ids.get(id),createElement:node}});
 vm.runInContext(source.slice(start,end),context);
 const render=(date,ar)=>vm.runInContext(`renderReturnWorklist(${JSON.stringify(date)},${ar})`,context);
 const rows=()=>ids.get("return-worklist-rows").children.map(row=>row.children.slice(0,5).map(cell=>cell.children.map(value=>value.textContent??value).join("")));
 render("2026-12-31",false);
 assert.deepEqual(rows(),[
  ["DEMO-B1","DEMO-C","2026-12-20","11 days overdue","3"],
  ["DEMO-FLIGHT","Standalone","2026-12-20","11 days overdue","4"],
  ["DEMO-TODAY","Standalone","2026-12-31","Due today","3"]
 ]);
 render("2026-12-31",true);
 assert.equal(rows()[1][1],"خارج الحملات");
 assert.equal(rows()[2][3],"مستحق اليوم");
 const fields=index=>ids.get("return-worklist-rows").children[index].children[5].children[0];
 let form=fields(0);
 form.children[0].value="response_received";
 form.submit({preventDefault(){}});
 assert.match(form.children[2].textContent,/وصل ردّ/);
 render("2026-12-31",false);
 assert.equal(fields(0).children[0].value,"");
 assert.match(fields(0).children[2].textContent,/Response received/);
 const history=index=>ids.get("return-worklist-rows").children[index].children[5].children[1];
 assert.equal(history(0).children[1].children.length,1);
 assert.equal(history(1).hidden,true);
 assert.equal(fields(1).children[0].value,"");
 form=fields(0);
 cannotWrite=true;
 form.children[0].value="needs_review";
 form.submit({preventDefault(){}});
 assert.match(form.children[2].textContent,/Could not save/);
 assert.equal(JSON.parse(stored).entries[0].outcome,"response_received");
 assert.equal(history(0).children[1].children.length,1);
 cannotWrite=false;
 form.children[0].value="needs_review";
 form.submit({preventDefault(){}});
 assert.equal(form.children[0].value,"");
 assert.equal(history(0).children[1].children.length,2);
 assert.equal(history(0).open,true);
 assert.equal(history(1).hidden,true);
 const filter=ids.get("return-worklist-filter");
 const show=id=>{filter.value=id;vm.runInContext("applyFollowupFilter(false)",context)};
 const displayed=()=>ids.get("return-worklist-rows").children.filter(r=>!r.hidden).map(r=>r.dataset.followup);
 assert.deepEqual(filter.children.map(x=>x.value),["all","uncontacted","attempted_no_reply","response_received","needs_review"]);
 show("needs_review");
 assert.deepEqual(displayed(),["needs_review"]);
 assert.match(ids.get("return-worklist-count").textContent,/Showing 1 of 3/);
 form.children[0].value="attempted_no_reply";
 form.submit({preventDefault(){}});
 assert.deepEqual(displayed(),[]);
 assert.equal(filter.focused,true);
 assert.match(ids.get("return-worklist-empty").textContent,/No bookings match/);
 show("attempted_no_reply");
 assert.deepEqual(displayed(),["attempted_no_reply"]);
 const campaign=ids.get("return-worklist-campaign-filter");
 const showCampaign=id=>{campaign.value=id;vm.runInContext("applyFollowupFilter(false)",context)};
 const displayedBookings=()=>ids.get("return-worklist-rows").children.filter(r=>!r.hidden).map(r=>r.children[0].children[0].textContent);
 const summary=ids.get("campaign-return-demo");
 const renderSummary=()=>vm.runInContext('renderCampaignReturnDemo("2026-12-31",false)',context);
 renderSummary();
 const unfilteredSummary=summary.textContent;
 const beforeFilters=stored;
 assert.deepEqual(campaign.children.map(x=>x.value),["all","campaign:demo-c","standalone"]);
 showCampaign("campaign:demo-c");
 assert.deepEqual(displayedBookings(),["DEMO-B1"]);
 showCampaign("standalone");
 assert.deepEqual(displayedBookings(),[]);
 show("uncontacted");
 assert.deepEqual(displayedBookings(),["DEMO-FLIGHT","DEMO-TODAY"]);
 const timing=ids.get("return-worklist-timing-filter");
 const showTiming=id=>{timing.value=id;vm.runInContext("applyFollowupFilter(false)",context)};
 assert.deepEqual(timing.children.map(x=>x.value),["all","due_today","overdue"]);
 showTiming("due_today");
 assert.deepEqual(displayedBookings(),["DEMO-TODAY"]);
 render("2026-12-31",true);
 assert.equal(timing.value,"due_today");
 assert.equal(timing.children[1].textContent,"مستحق اليوم");
 showTiming("overdue");
 assert.deepEqual(displayedBookings(),["DEMO-FLIGHT"]);
 showTiming("all");
 assert.deepEqual(displayedBookings(),["DEMO-FLIGHT","DEMO-TODAY"]);
 showCampaign("campaign:demo-c");
 assert.deepEqual(displayedBookings(),[]);
 show("attempted_no_reply");
 assert.deepEqual(displayedBookings(),["DEMO-B1"]);
 render("2026-12-31",true);
 assert.equal(campaign.value,"campaign:demo-c");
 assert.equal(campaign.children[2].textContent,"خارج الحملات");
 assert.deepEqual(displayedBookings(),["DEMO-B1"]);
 renderSummary();
 assert.equal(summary.textContent,unfilteredSummary);
 assert.equal(stored,beforeFilters);
 render("2026-12-30",false);
 assert.equal(campaign.value,"campaign:demo-c");
 assert.equal(filter.value,"attempted_no_reply");
 assert.deepEqual(displayed(),[]);
 cannotRead=true;
 render("2026-12-31",false);
 assert.equal(fields(0).children[1].disabled,true);
 assert.equal(filter.disabled,true);
 assert.equal(filter.value,"all");
 assert.match(ids.get("return-worklist-warning").textContent,/saving is unavailable/);
 assert.equal(campaign.disabled,false);
 assert.equal(timing.disabled,false);
 assert.deepEqual(displayedBookings(),["DEMO-B1"]);
 showCampaign("standalone");
 assert.deepEqual(displayedBookings(),["DEMO-FLIGHT","DEMO-TODAY"]);
 cannotRead=false;
 render("2026-12-19",false);
 assert.deepEqual(rows(),[]);
 assert.equal(ids.get("return-worklist-table").hidden,true);
 assert.match(ids.get("return-worklist-empty").textContent,/No returns/);
 render("",false);
 assert.equal(ids.get("return-worklist").hidden,true);
 assert.equal(ids.get("return-worklist-empty").textContent,"");
 assert.deepEqual(rows(),[]);
});
