import test from "node:test";import assert from "node:assert/strict";import {directoryMetrics,filterDirectory,listingBlockers,listingEligible,normalizeDirectoryEntry,safeDirectory,validateDirectoryEntry,verificationStatus} from "../docs/directory-model.mjs";
const valid={code:"ORG-101",displayName:"Example Travel Co",country:"Syria",scope:"syrian",category:"travel_company",service:"multi_service",reviewedAt:"2099-01-01",nextReview:"2099-07-01",registrationVerified:"on",licenseVerified:"on",channelVerified:"on",serviceEvidenceVerified:"on",agreementVerified:"on",publicApproved:"on",notes:"Synthetic organization"};
test("validates and normalizes an organization entry",()=>{assert.deepEqual(validateDirectoryEntry(valid),[]);const item=normalizeDirectoryEntry(valid,"o");assert.equal(item.registrationVerified,true);assert.equal(item.publicApproved,true)});
test("rejects invalid names, enums and review dates",()=>{assert.deepEqual(validateDirectoryEntry({...valid,code:"",displayName:"",country:"",scope:"local",category:"person",service:"payment",reviewedAt:"2099-02-30",nextReview:"2098-01-01",notes:"x".repeat(241)}),["code","displayName","country","scope","category","service","reviewedAt","notes"])});
test("requires all evidence plus public approval and current review",()=>{const ok=normalizeDirectoryEntry(valid,"ok");assert.deepEqual(verificationStatus(ok),{verified:true,score:100,blockers:[]});assert.equal(listingEligible(ok,"2099-02-01"),true);assert.equal(listingEligible({...ok,licenseVerified:false},"2099-02-01"),false);assert.equal(listingEligible({...ok,publicApproved:false},"2099-02-01"),false);assert.equal(listingEligible(ok,"2100-01-01"),false)});
test("restores valid unique directory records only",()=>{const one=normalizeDirectoryEntry(valid,"same"),other={...one,id:"other"};assert.deepEqual(safeDirectory([null,{...one,id:" "},one,{...one,code:"duplicate"},other]).map(x=>x.id),["same","other"])});
test("tracks verified public Syrian and international listings",()=>{const items=[normalizeDirectoryEntry(valid,"a"),normalizeDirectoryEntry({...valid,scope:"international",country:"Germany"},"b"),normalizeDirectoryEntry({...valid,licenseVerified:false},"c"),normalizeDirectoryEntry({...valid,nextReview:"2099-01-15"},"d"),normalizeDirectoryEntry({...valid,nextReview:"2098-12-01"},"e")];assert.deepEqual(directoryMetrics(items,"2099-01-01"),{total:5,verified:4,public:3,syrian:2,international:1,dueReview:1,expired:1})});
test("filters public directory by name, scope and category",()=>{const items=[normalizeDirectoryEntry(valid,"a"),normalizeDirectoryEntry({...valid,displayName:"Global Agency",scope:"international",category:"agency",country:"Germany"},"b")];assert.deepEqual(filterDirectory(items,{query:"global",scope:"international",category:"agency",publicOnly:true,today:"2099-02-01"}).map(x=>x.id),["b"])});

test("excludes future reviews from eligibility, metrics and public-only results",()=>{
  const ready=normalizeDirectoryEntry(valid,"ready");
  const future={...ready,id:"future",reviewedAt:"2099-01-02"};
  assert.deepEqual(listingBlockers(future,"2099-01-01"),["futureReview"]);
  assert.equal(listingEligible(future,"2099-01-01"),false);
  assert.equal(directoryMetrics([ready,future],"2099-01-01").public,1);
  assert.deepEqual(filterDirectory([ready,future],{publicOnly:true,today:"2099-01-01"}),[ready]);
  assert.equal(listingEligible(future,"2099-01-02"),true);
});
test("includes the last eligible day and explains expired, invalid and incomplete reviews",()=>{
  const ready=normalizeDirectoryEntry(valid,"ready");
  assert.deepEqual(listingBlockers(ready,"2099-07-01"),[]);
  assert.deepEqual(listingBlockers(ready,"2099-07-02"),["expiredReview"]);
  assert.deepEqual(listingBlockers(ready,""),["invalidReviewDates"]);
  assert.deepEqual(listingBlockers({...ready,licenseVerified:false,publicApproved:false},"2099-02-01"),["licenseVerified","publicApproval"]);
});

test("directory page explains blocked demo records in Arabic and English",async()=>{
  class Element {
    constructor(){this.children=[];this.handlers={};this.dataset={};this.textContent="";this.value="";this.checked=false}
    append(...items){this.children.push(...items)}
    replaceChildren(...items){this.children=items}
    addEventListener(event,handler){this.handlers[event]=handler}
    get text(){return [this.textContent,...this.children.map(item=>item.text)].join(" ")}
  }
  const elements=new Map(),root={};
  const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)};
  const today=new Date().toISOString().slice(0,10),future=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const records=[
    normalizeDirectoryEntry({...valid,code:"DEMO-SY",reviewedAt:today,nextReview:future,licenseVerified:false},"a"),
    normalizeDirectoryEntry({...valid,code:"DEMO-FUTURE",reviewedAt:future,nextReview:future},"b"),
    normalizeDirectoryEntry({...valid,code:"DEMO-READY",reviewedAt:today,nextReview:future},"c")
  ];
  const previous={document:globalThis.document,localStorage:globalThis.localStorage};
  const saved=new Map([["zarzour-verified-directory-v1",JSON.stringify(records)]]);
  try{
    globalThis.document={documentElement:root,getElementById:get,createElement:()=>new Element(),querySelectorAll:()=>[]};
    Object.defineProperty(globalThis,"localStorage",{value:saved,configurable:true});
    saved.getItem=saved.get.bind(saved);saved.setItem=saved.set.bind(saved);
    await import("../docs/directory.mjs");
    assert.equal(root.dir,"rtl");
    assert.match(get("rows").text,/ناقص إثبات الترخيص/);
    assert.match(get("rows").text,/موعد المراجعة لم يحن بعد/);
    get("language").handlers.click();
    assert.equal(root.dir,"ltr");
    assert.match(get("rows").text,/License evidence missing/);
    assert.match(get("rows").text,/Review date is in the future/);
    get("public-only").checked=true;
    get("public-only").handlers.change();
    assert.equal(get("rows").children.length,1);
    assert.match(get("rows").text,/DEMO-READY/);
  }finally{
    if(previous.document===undefined)delete globalThis.document;else globalThis.document=previous.document;
    if(previous.localStorage===undefined)delete globalThis.localStorage;else Object.defineProperty(globalThis,"localStorage",{value:previous.localStorage,configurable:true});
  }
});
