import { summarizeReturnOperations } from "./return-tracking.mjs";
import {
  campaignReturnSummary, campaignReturnCoverageGaps, sampleReturnFollowups, saveSampleReturnFollowup,
  RETURN_FOLLOWUP_KEY, RETURN_FOLLOWUP_OUTCOMES
} from "./campaign-return-model.mjs";
import { calculateMetrics, safePrograms } from "./operations-model.mjs";
import { bookingMetrics, bookingReadiness, safeBookings } from "./bookings-model.mjs";
import { visaMetrics, safeVisaCases } from "./visas-model.mjs";
import { leadMetrics, safeLeads } from "./customers-model.mjs";
import { campaignMetrics, safeCampaigns } from "./campaigns-model.mjs";
import { groupMetrics, safeGroups } from "./pilgrim-groups-model.mjs";
import { safeContracts } from "./contracts-model.mjs";
import { guaranteeMetrics, safeGuarantees } from "./guarantees-model.mjs";
import { journalMetrics, safeJournalEntries } from "./accounting-model.mjs";
import { commissionMetrics, safeCommissions } from "./commissions-model.mjs";
import { partnerMetrics, safePartners } from "./partners-model.mjs";
import { directoryMetrics, safeDirectory } from "./directory-model.mjs";
import { summarizeModules, contractSnapshot, readDashboardModule } from "./dashboard-model.mjs";

const today = new Date().toISOString().slice(0, 10);
const definitions = [
  { id: "operations", key: "zarzour-operations-programs-v1", href: "operations.html", safe: safePrograms, metrics: items => { const m = calculateMetrics(items, today); return { total: m.programs, alerts: m.blocked, ready: m.ready }; } },
  { id: "bookings", key: "zarzour-bookings-v1", href: "bookings.html", safe: safeBookings, metrics: items => { const m = bookingMetrics(items, today); return { total: m.total, alerts: m.blocked + m.overdue + m.startingSoon, ready: items.filter(item => ["confirmed", "in_service"].includes(item.status) && bookingReadiness(item).ready).length }; } },
  { id: "visas", key: "zarzour-visa-cases-v1", href: "visas.html", safe: safeVisaCases, metrics: items => { const m = visaMetrics(items, today); return { total: m.total, alerts: m.blocked + m.overdue + m.dueSoon, ready: m.ready }; } },
  { id: "customers", key: "zarzour-customer-pipeline-v1", href: "customers.html", safe: safeLeads, metrics: items => { const m = leadMetrics(items, today); return { total: m.total, alerts: m.overdue, ready: m.booked }; } },
  { id: "campaigns", key: "zarzour-campaigns-v1", href: "campaigns.html", safe: safeCampaigns, metrics: items => { const m = campaignMetrics(items, today); return { total: m.total, alerts: m.blocked + m.ending, ready: Math.max(0, m.active - m.blocked) }; } },
  { id: "groups", key: "zarzour-pilgrim-groups-v1", href: "pilgrim-groups.html", safe: safeGroups, metrics: items => { const m = groupMetrics(items, today); return { total: m.total, alerts: m.blocked + m.returnDue + m.returnMissing, ready: m.ready }; } },
  { id: "contracts", key: "zarzour-contracts-v1", href: "contracts.html", safe: safeContracts, metrics: items => contractSnapshot(items, today) },
  { id: "guarantees", key: "zarzour-guarantees-v1", href: "guarantees.html", safe: safeGuarantees, metrics: items => { const m = guaranteeMetrics(items, today); return { total: m.total, alerts: m.blocked + m.expiredOpen + m.releasePending, ready: Math.max(0, m.active - m.blocked) }; } },
  { id: "accounting", key: "zarzour-accounting-journal-v1", href: "accounting.html", safe: safeJournalEntries, metrics: items => { const m = journalMetrics(items); return { total: m.total, alerts: m.review + m.blocked, ready: m.posted }; } },
  { id: "commissions", key: "zarzour-commissions-v1", href: "commissions.html", safe: safeCommissions, metrics: items => { const m = commissionMetrics(items); return { total: m.total, alerts: m.blocked, ready: Math.max(0, m.approved - m.blocked) }; } },
  { id: "partners", key: "zarzour-partners-v1", href: "partners.html", safe: safePartners, metrics: items => { const m = partnerMetrics(items); return { total: m.total, alerts: m.inReview, ready: m.verified }; } },
  { id: "directory", key: "zarzour-verified-directory-v1", href: "directory.html", safe: safeDirectory, metrics: items => { const m = directoryMetrics(items, today); return { total: m.total, alerts: m.dueReview + m.expired, ready: m.public }; } }
];

const words = {
  ar: { operations: "الرحلات", bookings: "الحجوزات", visas: "التأشيرات", customers: "العملاء", campaigns: "الحملات", groups: "المعتمرون", contracts: "العقود", guarantees: "الكفلاء", accounting: "المحاسبة", commissions: "العمولات", partners: "الشركاء", directory: "الدليل الموثق", attention: "يحتاج متابعة", active: "نشط", empty: "لا توجد بيانات", total: "إجمالي السجلات", alerts: "تنبيهات", ready: "جاهز", open: "فتح الوحدة", discarded: "توجد سجلات محلية غير صالحة أو مكررة لم تدخل في الإحصاءات؛ راجع الوحدة. العدد: ", unavailable: "تعذر قراءة البيانات المحلية لهذه الوحدة." },
  en: { operations: "Trips", bookings: "Bookings", visas: "Visas", customers: "Customers", campaigns: "Campaigns", groups: "Pilgrims", contracts: "Contracts", guarantees: "Guarantees", accounting: "Accounting", commissions: "Commissions", partners: "Partners", directory: "Verified directory", attention: "Needs attention", active: "Active", empty: "No data", total: "Total records", alerts: "Alerts", ready: "Ready", open: "Open module", discarded: "Invalid or duplicate local records were excluded; review the module. Count: ", unavailable: "Local data for this module could not be read." }
};
let lang;
try { lang = localStorage.getItem("zarzour-language"); } catch {}
if (!["ar", "en"].includes(lang)) lang = (navigator.language || "ar").toLowerCase().startsWith("en") ? "en" : "ar";

function read(definition) {
  return readDashboardModule(definition, { getItem: key => localStorage.getItem(key) });
}


// Fixed, synthetic records only. This preview never reads local customer registers.
const returnDemoRecords = Object.freeze([
  {status:"departed",expectedReturn:"2026-12-30"},
  {status:"return_due",expectedReturn:"2026-12-20"},
  {status:"follow_up",expectedReturn:"2026-11-20"},
  {status:"departed",expectedReturn:"2026-12-31"},
  {status:"departed",expectedReturn:"2027-01-05"},
  {status:"planned",expectedReturn:"2027-01-10"},
  {status:"returned",expectedReturn:"2026-12-24",actualReturn:"2026-12-24"}
].map(Object.freeze));
const campaignDemo = {
  campaigns: [{id:"demo-c",reference:"DEMO-C",service:"umrah",channel:"offline",status:"completed",startDate:"2026-11-01",endDate:"2026-11-30",inquiries:2,qualified:2,notes:""}],
  bookings: [
    {id:"demo-b1",reference:"DEMO-B1",service:"umrah",status:"in_service",travelers:3,startDate:"2026-12-01",endDate:"2026-12-20"},
    {id:"demo-b2",reference:"DEMO-B2",service:"umrah",status:"confirmed",travelers:2,startDate:"2026-12-01",endDate:"2026-12-20"},
    {id:"demo-flight",reference:"DEMO-FLIGHT",service:"flight",status:"in_service",travelers:4,startDate:"2026-12-01",endDate:"2026-12-20"},
    {id:"demo-hotel",reference:"DEMO-HOTEL",service:"hotel",status:"confirmed",travelers:2,startDate:"2026-12-01",endDate:"2026-12-20"},
    {id:"demo-cancelled",reference:"DEMO-CANCELLED",service:"tour",status:"cancelled",travelers:5,startDate:"2026-12-01",endDate:"2026-12-20"},
    {id:"demo-today",reference:"DEMO-TODAY",service:"flight",status:"in_service",travelers:3,startDate:"2026-12-01",endDate:"2026-12-31"},
    {id:"demo-soon",reference:"DEMO-SOON",service:"flight",status:"in_service",travelers:5,startDate:"2026-12-01",endDate:"2027-01-07"},
    {id:"demo-later",reference:"DEMO-LATER",service:"flight",status:"in_service",travelers:7,startDate:"2026-12-01",endDate:"2027-01-08"}
  ],
  links: [{campaignId:"demo-c",bookingId:"demo-b1"},{campaignId:"demo-c",bookingId:"demo-b2"}],
  returns: [{bookingId:"demo-b1",status:"departed",departureDate:"2026-12-01",expectedReturn:"2026-12-20"},
    {bookingId:"demo-flight",status:"departed",departureDate:"2026-12-01",expectedReturn:"2026-12-20"},
    {bookingId:"demo-today",status:"departed",departureDate:"2026-12-01",expectedReturn:"2026-12-31"},
    {bookingId:"demo-soon",status:"departed",departureDate:"2026-12-01",expectedReturn:"2027-01-07"},
    {bookingId:"demo-later",status:"departed",departureDate:"2026-12-01",expectedReturn:"2027-01-08"}]
};
function renderCampaignReturnDemo(date,ar){
  const output = document.getElementById("campaign-return-demo");
  output.textContent = "";
  const result = campaignReturnSummary(campaignDemo,date);
  if(!result.ok) return;
  const [row] = result.rows;
  const {oneToSevenDays,eightToThirtyDays,overThirtyDays} = row.overdueBookedTravelers;
  output.textContent = ar
    ? `مثال لحملة وهمية: الحجوزات المتأخرة ${row.overdue} | المسافرون المسجّلون في تلك الحجوزات ${row.bookedTravelers.overdue} | حجوزات بلا سجل عودة ${row.untracked} | المسافرون المسجّلون في حجوزات بلا سجل عودة ${row.untrackedTravelers}. المسافرون المسجّلون حسب مدة تأخر حجوزاتهم: ١–٧ أيام: ${oneToSevenDays}؛ ٨–٣٠ يوماً: ${eightToThirtyDays}؛ أكثر من ٣٠ يوماً: ${overThirtyDays}.`
    : `Fictional campaign: Overdue bookings ${row.overdue} | Travelers booked on overdue bookings ${row.bookedTravelers.overdue} | Bookings without a return record ${row.untracked} | Travelers booked without a return record ${row.untrackedTravelers}. Booked travelers by days overdue: 1–7 days: ${oneToSevenDays}; 8–30 days: ${eightToThirtyDays}; over 30 days: ${overThirtyDays}.`;
  const {activeBookings,activeTravelers,activeWithoutReturn,overdue,overdueBookedTravelers} = result.standalone;
  output.textContent += ar
    ? ` مثال لحجوزات وهمية خارج الحملات: حجوزات مؤكّدة أو قيد التنفيذ ${activeBookings} | المسافرون المسجّلون فيها ${activeTravelers} | حجوزات منها بلا سجل عودة ${activeWithoutReturn} | سجلات العودة المتأخرة ${overdue} | المسافرون المسجّلون في الحجوزات ذات العودة المتأخرة ${overdueBookedTravelers}.`
    : ` Fictional bookings outside campaigns: Confirmed or in service ${activeBookings} | Travelers booked ${activeTravelers} | Active bookings without a return record ${activeWithoutReturn} | Overdue return records ${overdue} | Travelers booked on overdue returns ${overdueBookedTravelers}.`;
  const standalone = result.standalone;
  const line = (key,en,arabic,headcounts) => `${ar ? arabic : en}: ${standalone[key]} / ${headcounts[key]}`;
  const due = [
    line("dueToday","Due today","تستحق اليوم",standalone.bookedTravelers),
    line("dueNextSevenDays","Next 7 days","خلال الأيام السبعة المقبلة",standalone.bookedTravelers),
    line("later","Later","بعد ذلك",standalone.bookedTravelers)
  ];
  const age = [
    line("oneToSevenDays","1–7 days","١–٧ أيام",standalone.overdueBookedTravelersBySeverity),
    line("eightToThirtyDays","8–30 days","٨–٣٠ يوماً",standalone.overdueBookedTravelersBySeverity),
    line("overThirtyDays","Over 30 days","أكثر من ٣٠ يوماً",standalone.overdueBookedTravelersBySeverity)
  ];
  const separator = ar ? "؛ " : "; ";
  output.textContent += ar
    ? ` عودة الحجوزات خارج الحملات (سجلات / مسافرون مسجّلون): ${due.join(separator)}. حسب مدة التأخر: ${age.join(separator)}.`
    : ` Standalone returns (records / booked travelers): ${due.join(separator)}. By days overdue: ${age.join(separator)}.`;
}
// Match the existing Bookings page labels. These describe the service, not return eligibility.
const returnCoverageServiceLabels = {
  ar: {flight:"تذاكر طيران", hotel:"فندق", transport:"نقل", tour:"برنامج سياحي", umrah:"عمرة", hajj:"حج"},
  en: {flight:"Flight", hotel:"Hotel", transport:"Transport", tour:"Tour", umrah:"Umrah", hajj:"Hajj"}
};
function returnCoverageRows(items,filter,ar){
  const labels = returnCoverageServiceLabels[ar ? "ar" : "en"];
  return items.filter(item => filter === "all" || item.service === filter)
    .map(item => [item.bookingReference, item.campaignReference ?? (ar ? "خارج الحملات" : "Standalone"), labels[item.service]]);
}

function returnCoverageCsv(rows,ar){
  const headers = ar ? ["مرجع الحجز","الحملة","نوع الخدمة"] : ["Booking reference","Campaign","Service type"];
  const cell = value => {
    const safe = /^[\s\uFEFF\u200B]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"','""') + '"';
  };
  return "\uFEFF" + [headers, ...rows].map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

function downloadReturnCoverage(date,filter,ar){
  const result = campaignReturnCoverageGaps(campaignDemo,date);
  if (!result.ok) return;
  const rows = returnCoverageRows(result.items,filter,ar);
  if (!rows.length) return;
  const body = new Blob([returnCoverageCsv(rows,ar)],{type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(body);
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = `zarzour-sample-return-review-${date}-${ar ? "ar" : "en"}.csv`;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
}

function renderReturnCoverage(date,ar){
  const area = document.getElementById("return-coverage");
  const filter = document.getElementById("return-coverage-service-filter");
  const exportButton = document.getElementById("return-coverage-export");
  const rows = document.getElementById("return-coverage-rows");
  const table = document.getElementById("return-coverage-table");
  const status = document.getElementById("return-coverage-status");
  rows.replaceChildren();
  const result = campaignReturnCoverageGaps(campaignDemo,date);
  area.hidden = false;
  filter.disabled = !result.ok;
  exportButton.disabled = true;
  if (!result.ok) {
    table.hidden = true;
    status.textContent = ar ? "تعذّر فحص السجلات التجريبية لهذا التاريخ." : "Could not check the sample records for this date.";
    return;
  }
  const visible = returnCoverageRows(result.items,filter.value,ar);
  exportButton.disabled = visible.length === 0;
  table.hidden = visible.length === 0;
  if (!result.items.length) {
    status.textContent = ar ? "لا توجد حجوزات نشطة بلا سجل عودة في المثال." : "No active sample bookings without a return record.";
  } else if (!visible.length) {
    status.textContent = ar ? "ما في حجوزات تجريبية للمراجعة من هالنوع." : "No sample bookings of this service type to review.";
  } else {
    status.textContent = ar
      ? `الحجوزات المعروضة: ${visible.length} من ${result.items.length}`
      : `Showing ${visible.length} of ${result.items.length} bookings`;
  }
  for (const values of visible) {
    const row = document.createElement("tr");
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    rows.append(row);
  }
}
function followupControl(item,date,ar,disabled,onSaved){
  const labels = followupOutcomeLabels(ar);
  const cell = document.createElement("td");
  const form = document.createElement("form");
  form.className = "sample-followup";
  const select = document.createElement("select");
  select.setAttribute("aria-label", `${ar ? "نتيجة المتابعة" : "Follow-up outcome"}: ${item.bookingReference}`);
  select.required = true;
  select.disabled = disabled;
  for (const value of ["", ...RETURN_FOLLOWUP_OUTCOMES]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value ? labels[value] : (ar ? "اختر نتيجة" : "Select outcome");
    select.append(option);
  }
  select.value = "";
  const save = document.createElement("button");
  save.type = "submit";
  save.disabled = disabled;
  save.textContent = ar ? "إضافة للمتابعة" : "Add follow-up";
  save.setAttribute("aria-label", `${ar ? "إضافة نتيجة للمتابعة" : "Add follow-up outcome"}: ${item.bookingReference}`);
  const status = document.createElement("p");
  status.setAttribute("role","status");
  const saved = (value,recordedOn) => {
    status.textContent = `${ar ? "تم الحفظ" : "Saved"}: ${labels[value]} · ${recordedOn}`;
  };
  const details = document.createElement("details");
  const historyTitle = document.createElement("summary");
  const historyList = document.createElement("ol");
  details.append(historyTitle,historyList);
  const showHistory = history => {
    details.hidden = history.length === 0;
    historyTitle.textContent = `${ar ? "سجل المتابعة" : "Follow-up history"} (${history.length})`;
    historyList.replaceChildren();
    for (const entry of history) {
      const row = document.createElement("li");
      const time = document.createElement("time");
      time.dateTime = time.textContent = entry.recordedOn;
      time.dir = "ltr";
      row.append(time," · ",labels[entry.outcome]);
      historyList.append(row);
    }
  };
  showHistory(item.followupHistory);
  if (item.followup) saved(item.followup.outcome,item.followup.recordedOn);
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if (disabled || !select.value) return;
    try {
      const outcome = select.value;
      const next = saveSampleReturnFollowup(campaignDemo,date,localStorage.getItem(RETURN_FOLLOWUP_KEY),item.bookingId,outcome);
      if (!next.ok) {
        if (next.reason === "newer_followup_exists") {
          status.textContent = ar ? "توجد نتيجة من تاريخ مراجعة أحدث، ولم تُستبدل." : "A newer outcome exists and was not replaced.";
          return;
        }
        throw new Error(next.reason);
      }
      localStorage.setItem(RETURN_FOLLOWUP_KEY,next.serialized);
      const updated = sampleReturnFollowups(campaignDemo,date,next.serialized).items
        .find(row => row.bookingId === item.bookingId);
      showHistory(updated.followupHistory);
      select.value = "";
      details.open = true;
      saved(outcome,date);
      onSaved(updated.followup?.outcome ?? "uncontacted");
    } catch {
      status.textContent = ar ? "تعذّر الحفظ في هذا المتصفح." : "Could not save in this browser.";
    }
  });
  form.append(select,save,status);
  cell.append(form,details);
  return cell;
}
function followupOutcomeLabels(ar) {
  return ar
    ? { attempted_no_reply:"ما ردّ", response_received:"وصل ردّ", needs_review:"بحاجة لمراجعة" }
    : { attempted_no_reply:"No reply", response_received:"Response received", needs_review:"Needs review" };
}
function configureFollowupFilter(ar, disabled) {
  const filter = document.getElementById("return-worklist-filter");
  const prev = filter.value;
  const labels = {
    all: ar ? "الكل" : "All",
    uncontacted: ar ? "ما في نتيجة مسجّلة" : "No outcome recorded",
    ...followupOutcomeLabels(ar)
  };
  filter.replaceChildren();
  for (const [value, label] of Object.entries(labels)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    filter.append(option);
  }
  filter.disabled = disabled;
  filter.value = !disabled && Object.hasOwn(labels, prev) ? prev : "all";
}
function configureCampaignFilter(ar, disabled) {
  const filter = document.getElementById("return-worklist-campaign-filter");
  const previous = filter.value;
  const options = [
    ["all", ar ? "كل الحملات والحجوزات" : "All campaigns and bookings"],
    ...campaignDemo.campaigns.map(({id, reference}) => [`campaign:${id}`, reference]),
    ["standalone", ar ? "خارج الحملات" : "Standalone bookings"]
  ];
  filter.replaceChildren();
  for (const [value, label] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    if (value.startsWith("campaign:")) option.dir = "ltr";
    filter.append(option);
  }
  filter.disabled = disabled;
  filter.value = options.some(([value]) => value === previous) ? previous : "all";
}
function configureTimingFilter(ar, disabled) {
  const filter = document.getElementById("return-worklist-timing-filter");
  const previous = filter.value;
  const labels = {all:ar?"الكل":"All", due_today:ar?"مستحق اليوم":"Due today", overdue:ar?"متأخر":"Overdue"};
  filter.replaceChildren();
  for (const [value,text] of Object.entries(labels)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    filter.append(option);
  }
  filter.disabled = disabled;
  filter.value = Object.hasOwn(labels,previous) ? previous : "all";
}
function applyFollowupFilter(ar) {
  const timing = document.getElementById("return-worklist-timing-filter").value;
  const campaign = document.getElementById("return-worklist-campaign-filter").value;
  const filter = document.getElementById("return-worklist-filter");
  const body = document.getElementById("return-worklist-rows");
  const table = document.getElementById("return-worklist-table");
  const empty = document.getElementById("return-worklist-empty");
  const count = document.getElementById("return-worklist-count");
  let shown = 0;
  for (const row of body.children) {
    row.hidden = (campaign !== "all" && row.dataset.campaign !== campaign)
      || (filter.value !== "all" && row.dataset.followup !== filter.value)
      || (timing !== "all" && row.dataset.timing !== timing);
    if (!row.hidden) shown++;
  }
  table.hidden = shown === 0;
  empty.hidden = shown !== 0;
  empty.textContent = shown ? "" : body.children.length
    ? (ar ? "ما في حجوزات بتطابق هالتصفية." : "No bookings match this filter.")
    : (ar ? "لا توجد عودة مستحقة اليوم أو متأخرة في المثال." : "No returns are due today or overdue in this sample.");
  count.textContent = shown ? (ar ? `الحجوزات الظاهرة: ${shown} من ${body.children.length}` : `Showing ${shown} of ${body.children.length} bookings`) : "";
}
function renderReturnWorklist(date,ar){
  const area = document.getElementById("return-worklist");
  const body = document.getElementById("return-worklist-rows");
  const warning = document.getElementById("return-worklist-warning");
  let raw = null, available = true;
  try { raw = localStorage.getItem(RETURN_FOLLOWUP_KEY); } catch { available = false; }
  const result = sampleReturnFollowups(campaignDemo,date,raw);
  const allowSave = available && result.storageValid;
  warning.textContent = "";
  warning.hidden = true;
  if (result.ok && !allowSave) {
    warning.hidden = false;
    warning.textContent = ar ? "تعذّرت قراءة نتائج المتابعة المحلية؛ الحفظ غير متاح." : "Local follow-up outcomes could not be read; saving is unavailable.";
  }
  body.replaceChildren();
  area.hidden = !result.ok;
  configureCampaignFilter(ar, !result.ok);
  configureTimingFilter(ar, !result.ok);
  configureFollowupFilter(ar, !result.ok || !allowSave);
  if (!result.ok) {
    document.getElementById("return-worklist-table").hidden = true;
    const empty = document.getElementById("return-worklist-empty");
    empty.hidden = true;
    empty.textContent = "";
    document.getElementById("return-worklist-count").textContent = "";
    return;
  }
  for (const item of result.items) {
    const row = document.createElement("tr");
    const booking = document.createElement("bdi");
    booking.textContent = item.bookingReference;
    const source = document.createElement("bdi");
    source.textContent = item.campaignReference ?? (ar ? "خارج الحملات" : "Standalone");
    const dateNode = document.createElement("time");
    dateNode.dateTime = dateNode.textContent = item.expectedReturn;
    dateNode.dir = "ltr";
    const timing = item.timing === 'due_today'
      ? (ar ? "مستحق اليوم" : "Due today")
      : (ar ? `متأخر (${item.daysOverdue} يوم)` : `${item.daysOverdue} day${item.daysOverdue === 1 ? "" : "s"} overdue`);
    for (const value of [booking,source,dateNode,timing,String(item.bookedTravelers)]) {
      const cell = document.createElement("td");
      cell.append(value);
      row.append(cell);
    }
    row.dataset.campaign = item.campaignId === null ? "standalone" : `campaign:${item.campaignId}`;
    row.dataset.followup = item.followup?.outcome ?? "uncontacted";
    row.dataset.timing = item.timing;
    row.append(followupControl(item,date,ar,!allowSave,outcome=>{
      row.dataset.followup = outcome;
      applyFollowupFilter(ar);
      if (row.hidden) document.getElementById("return-worklist-filter").focus();
    }));
    body.append(row);
  }
  applyFollowupFilter(ar);
}
function renderReturnDemo(){
  const date = document.getElementById("return-demo-date").value;
  const metrics = document.getElementById("return-demo-metrics");
  const error = document.getElementById("return-demo-error");
  const result = summarizeReturnOperations(returnDemoRecords,date);
  metrics.replaceChildren();
  error.textContent = "";
  const ar = lang === "ar";
  renderCampaignReturnDemo(date,ar);
  renderReturnWorklist(date,ar);
  renderReturnCoverage(date,ar);
  if(!result.ok){
    error.textContent = ar ? "تعذر إعداد الملخص لهذا التاريخ؛ اختر تاريخاً صالحاً لا يسبق العودة المسجلة في المثال." : "Cannot summarize this date. Choose a valid date no earlier than the recorded sample return.";
    return;
  }
  const rows = [
    [ar?"سجلات عودة متأخرة":"Overdue return records",result.deadlines.overdue],
    [ar?"العودة اليوم":"Due today",result.deadlines.dueToday],
    [ar?"خلال 7 أيام":"Next 7 days",result.deadlines.dueNextSevenDays],
    [ar?"تأخير 1–7 أيام":"1–7 days late",result.escalations.oneToSevenDays],
    [ar?"تأخير 8–30 يوماً":"8–30 days late",result.escalations.eightToThirtyDays],
    [ar?"تأخير أكثر من 30 يوماً":"Over 30 days late",result.escalations.overThirtyDays],
    [ar?"تمت العودة":"Returned",result.queue.counts.returned]
  ];
  for(const [label,value] of rows){
    const stat=document.createElement("span"),strong=document.createElement("b");
    strong.textContent=String(value);
    stat.append(strong,document.createTextNode(label));
    metrics.append(stat);
  }
}

function render() {
  const summary = summarizeModules(definitions.map(read));
  const t = words[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-ar][data-en]").forEach(node => node.textContent = node.dataset[lang]);
  document.getElementById("language").textContent = lang === "ar" ? "English" : "العربية";
  for (const [key, value] of Object.entries(summary.totals)) {
    const node = document.getElementById(`metric-${key}`);
    if (node) node.textContent = value;
  }
  const board = document.getElementById("module-board");
  board.replaceChildren();
  renderReturnDemo();
  for (const item of summary.modules) {
    const card = document.createElement("article"); card.className = `module ${item.health}`;
    const heading = document.createElement("h2"); heading.textContent = t[item.id];
    const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = t[item.health];
    const stats = document.createElement("div"); stats.className = "module-stats";
    for (const [label, value] of [[t.total, item.total], [t.alerts, item.alerts], [t.ready, item.ready]]) {
      const stat = document.createElement("span"); const strong = document.createElement("b"); strong.textContent = value;
      stat.append(strong, document.createTextNode(label)); stats.append(stat);
    }
    const link = document.createElement("a"); link.className = "open"; link.href = item.href; link.textContent = t.open;
    card.append(badge, heading, stats);
    if (item.unavailable) { const message = document.createElement("p"); message.className = "error"; message.textContent = t.unavailable; card.append(message); }
    if(item.discarded){const message=document.createElement("p");message.className="error";message.textContent=t.discarded+item.discarded;card.append(message);}
    card.append(link); board.append(card);
  }
}

document.getElementById("language").addEventListener("click", () => { lang = lang === "ar" ? "en" : "ar"; try { localStorage.setItem("zarzour-language", lang); } catch {} render(); });
document.getElementById("refresh").addEventListener("click", render);
document.getElementById("return-demo-date").addEventListener("input", renderReturnDemo);
document.getElementById("return-coverage-service-filter").addEventListener("change", () =>
  renderReturnCoverage(document.getElementById("return-demo-date").value, lang === "ar"));
document.getElementById("return-coverage-export").addEventListener("click", () =>
  downloadReturnCoverage(document.getElementById("return-demo-date").value, document.getElementById("return-coverage-service-filter").value, lang === "ar"));
document.getElementById("return-worklist-filter").addEventListener("change", () => applyFollowupFilter(lang === "ar"));
document.getElementById("return-worklist-campaign-filter").addEventListener("change", () => applyFollowupFilter(lang === "ar"));
document.getElementById("return-worklist-timing-filter").addEventListener("change", () => applyFollowupFilter(lang === "ar"));
render();


window.addEventListener("storage", event => {
 if(event.storageArea!==localStorage)return;
 if(event.key!==null&&event.key!=="zarzour-language"&&!definitions.some(definition=>definition.key===event.key))return;
 if(event.key===null||event.key==="zarzour-language"){
  try{const saved=localStorage.getItem("zarzour-language");lang=["ar","en"].includes(saved)?saved:(navigator.language||"ar").toLowerCase().startsWith("en")?"en":"ar"}
  catch{lang=(navigator.language||"ar").toLowerCase().startsWith("en")?"en":"ar"}
 }
 render();
});
