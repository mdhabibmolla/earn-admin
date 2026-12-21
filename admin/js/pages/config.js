import { auth, db, doc, collection, getDoc, getDocs, query, orderBy, limit, writeBatch, serverTimestamp } from "../fb.js";
import { $, esc, num, dt, toast, run, showError, modal, confirmDialog, skeleton, emptyState, taka, searchBox } from "../ui.js";
import { icon } from "../icons.js";

const DAYS = ["১ম", "২য়", "৩য়", "৪র্থ", "৫ম", "৬ষ্ঠ", "৭ম"];
const BAD_INT = "০ বা বড় পূর্ণসংখ্যা দিন";
const BAD_WEEK = "৭টি ঘরই পূরণ করুন (০ বা বড় পূর্ণসংখ্যা)";
const BAD_SPIN = "সব ঘর পূরণ করুন (০ বা বড় পূর্ণসংখ্যা)";
const CAP = "‘এক লেখায় সর্বোচ্চ পয়েন্ট’";
const WIDE = new Set(["text", "week", "spin"]);

// Field types: int, bool, text, week (7 numbers), spin (reward + weight rows).
const intField = (k, label, unit, hint, fallback) => ({ k, label, type: "int", unit, hint, fallback });
const boolField = (k, label, hint) => ({ k, label, type: "bool", hint });
const textField = (k, label, hint) => ({ k, label, type: "text", hint });
// A field holding reward points: the presets scale it. Anything else stays untouched.
const rewardField = (...args) => ({ ...intField(...args), reward: true });
// A risky field: saving a change needs the CONFIRM word, and the field is marked red.
const dangerous = (f) => ({ ...f, danger: true });
const CONFIRM_WORD = "CONFIRM";

// Preset buttons: [label, multiplier of the last saved reward values].
const PRESETS = { low: ["কম খরচ", 0.7], normal: ["স্বাভাবিক", 1], event: ["ইভেন্ট মোড", 1.5] };

const GROUPS = [
  { icon: "wrench", title: "রক্ষণাবেক্ষণ (Maintenance)", flag: "maintenance", fields: [
    dangerous(boolField("maintenance", "Maintenance মোড", "চালু থাকলে ইউজার আয়/উইথড্র করতে পারবে না।")),
    textField("maintenanceMessage", "বার্তা (বাংলা)"),
    textField("maintenanceMessageEn", "বার্তা (English)"),
  ] },
  { icon: "gear", title: "সাধারণ", fields: [
    intField("pointsPerTaka", "১ টাকা = কত পয়েন্ট", "পয়েন্ট", "বেশি দিলে প্রতি পয়েন্টের মান কমবে।"),
    intField("maxPointsPerWrite", "এক লেখায় সর্বোচ্চ পয়েন্ট", "পয়েন্ট", "একবারে ইউজারের হিসাবে সর্বোচ্চ যত পয়েন্ট যোগ হতে পারে। ভিডিও, স্ক্র্যাচ, স্পিন, গেম ও চেক-ইনের পুরস্কার এর মধ্যে থাকতে হবে।"),
    intField("minSecondsBetweenEarns", "দুই আয়ের মাঝে ন্যূনতম বিরতি", "সেকেন্ড"),
    textField("supportContact", "সাপোর্ট যোগাযোগ", "ইমেইল বা লিংক।"),
    { k: "checkInRewards", label: "৭ দিনের চেক-ইন পয়েন্ট", type: "week", reward: true, hint: "১ম থেকে ৭ম দিনের পয়েন্ট।" },
  ] },
  { icon: "video", title: "ভিডিও ও বিজ্ঞাপন", fields: [
    rewardField("videoReward", "প্রতি ভিডিওতে পয়েন্ট", "পয়েন্ট"),
    intField("videoDailyLimit", "দৈনিক ভিডিও সীমা", "বার"),
    intField("videoCooldownSeconds", "ভিডিওর মাঝে অপেক্ষা", "সেকেন্ড"),
    intField("interstitialEveryActions", "কত অ্যাকশন পরপর ইন্টারস্টিশিয়াল", "অ্যাকশন", "০ দিলে বন্ধ।"),
    intField("interstitialMinSeconds", "ইন্টারস্টিশিয়ালের মাঝে ন্যূনতম বিরতি", "সেকেন্ড"),
  ] },
  { icon: "ticket", title: "স্ক্র্যাচ কার্ড", fields: [
    intField("scratchDailyLimit", "দৈনিক কার্ড সীমা", "টি"),
    boolField("scratchNeedsAd", "কার্ড খুলতে বিজ্ঞাপন লাগবে", "বন্ধ থাকলে বিজ্ঞাপন ছাড়াই কার্ড খোলা যাবে।"),
    intField("scratchCooldownSeconds", "বিজ্ঞাপন ছাড়া অপেক্ষা", "সেকেন্ড"),
    rewardField("scratchMinPoints", "সর্বনিম্ন পয়েন্ট", "পয়েন্ট"),
    rewardField("scratchMaxPoints", "সর্বোচ্চ পয়েন্ট", "পয়েন্ট"),
  ] },
  { icon: "wheel", title: "স্পিন হুইল", fields: [
    intField("spinDailyLimit", "দৈনিক স্পিন সীমা", "বার"),
    { k: "spinRewards", label: "হুইলের পয়েন্ট ও সম্ভাবনা-ওজন", type: "spin", reward: true, hint: "প্রতি সারিতে একটি পয়েন্ট ও তার ওজন। ওজন যত বেশি, সেই পয়েন্ট পাওয়ার সম্ভাবনা তত বেশি (ডানে % দেখাবে)।" },
  ] },
  { icon: "game", title: "গেম", fields: [
    intField("gameDailyLimit", "দৈনিক রাউন্ড সীমা", "রাউন্ড"),
    intField("gameExtraPerAd", "বিজ্ঞাপন দেখলে বাড়তি রাউন্ড", "রাউন্ড"),
    intField("gameExtraMaxPerDay", "দিনে সর্বোচ্চ বাড়তি রাউন্ড", "রাউন্ড"),
    intField("gameQuestionsPerRound", "প্রতি রাউন্ডে প্রশ্ন", "টি"),
    intField("gameQuestionSeconds", "প্রতি প্রশ্নের সময়", "সেকেন্ড", "সর্বনিম্ন ৫।"),
    intField("gameMemorySeconds", "মেমোরি গেমের সময়", "সেকেন্ড", "সর্বনিম্ন ২০।"),
    rewardField("gamePointsPerCorrect", "সঠিক উত্তরে পয়েন্ট", "পয়েন্ট"),
    rewardField("gameRoundBonus", "রাউন্ড শেষের বোনাস", "পয়েন্ট"),
    intField("gameStreakEvery", "কয়টি টানা সঠিকে স্ট্রিক", "টি", "০ দিলে স্ট্রিক বন্ধ।"),
    rewardField("gameStreakBonus", "স্ট্রিক বোনাস", "পয়েন্ট"),
    rewardField("gameMaxReward", "এক রাউন্ডে সর্বোচ্চ পয়েন্ট", "পয়েন্ট"),
  ] },
  { icon: "wallet", title: "উইথড্র", fields: [
    intField("withdrawMinTaka", "সর্বনিম্ন টাকা", "৳"),
    intField("withdrawMaxPerDayTaka", "দিনে সর্বোচ্চ টাকা", "৳"),
  ] },
  { icon: "share", title: "রেফার", fields: [
    rewardField("referralBonusReferee", "নতুন ইউজারের বোনাস", "পয়েন্ট"),
    intField("referralMinPoints", "বোনাসের জন্য নতুন ইউজারের ন্যূনতম আয়", "পয়েন্ট"),
    intField("referralPercentL1", "কমিশন: সরাসরি রেফারকারী (লেভেল ১)", "%", "বন্ধুর আয়ের যত শতাংশ পয়েন্ট রেফারকারী পাবে। বন্ধুর প্রথম উইথড্র পেইড হলে চালু হয়।", 10),
    intField("referralPercentL2", "কমিশন: রেফারকারীর রেফারকারী (লেভেল ২)", "%", "লেভেল ১ ইউজার যাকে রেফার করেছে তার আয়ের শতাংশ।", 5),
    intField("referralEnterHours", "কোড দেওয়ার সময়সীমা", "ঘণ্টা"),
    intField("supportCooldownSeconds", "সাপোর্ট মেসেজের মাঝে অপেক্ষা", "সেকেন্ড"),
  ] },
  { icon: "lock", title: "সুরক্ষা ও আপডেট", fields: [
    intField("maxDailyPoints", "দিনে সব উৎস মিলিয়ে সর্বোচ্চ পয়েন্ট", "পয়েন্ট", "০ দিলে সীমা নেই।", 0),
    dangerous(intField("minBuildNumber", "ন্যূনতম বিল্ড নম্বর", "", "এর কম বিল্ডের পুরনো অ্যাপ আপডেট ছাড়া চলবে না। ০ দিলে বন্ধ। ভুল দিলে সব ইউজার আটকে যেতে পারে — সাবধান।", 0)),
    textField("updateUrl", "আপডেটের লিংক", "Play Store বা ডাউনলোড লিংক।"),
  ] },
];

const FIELDS = GROUPS.flatMap((g) => g.fields);
const REWARD_FIELDS = FIELDS.filter((f) => f.reward);
const BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.k, f]));
const keysOf = (f) => (f.type === "spin" ? ["spinRewards", "spinWeights"] : [f.k]);
const KEY_LABEL = Object.fromEntries(FIELDS.flatMap((f) => keysOf(f).map((k) => [k, f.label])));
const ref = doc(db, "config", "app");
const HISTORY_SHOWN = 20;

const toInt = (raw) => {
  const s = String(raw).trim();
  const n = Number(s);
  return s !== "" && Number.isInteger(n) && n >= 0 ? n : null;
};
const round = (n) => Math.round(n * 100) / 100;

/** Saved reward values times [factor]: whole numbers, never below 1 (if saved >= 1), never above maxPointsPerWrite. */
function scaleRewards(saved, factor) {
  const cap = saved.maxPointsPerWrite > 0 ? saved.maxPointsPerWrite : Infinity;
  const one = (n) => (n > 0 ? Math.min(cap, Math.max(1, Math.round(n * factor))) : n);
  return Object.fromEntries(
    REWARD_FIELDS.filter((f) => saved[f.k] !== undefined).map((f) => [f.k, Array.isArray(saved[f.k]) ? saved[f.k].map(one) : one(saved[f.k])]),
  );
}

function fmtVal(v) {
  if (v === undefined) return "—";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "চালু" : "বন্ধ";
  return v === "" ? "(ফাঁকা)" : String(v);
}

// Optional: what one ad view earns you (৳). Lives only in this browser, never in Firestore or the config.
const AD_INCOME_KEY = "adIncomePerView";
const loadAdIncome = () => { try { return localStorage.getItem(AD_INCOME_KEY) ?? ""; } catch { return ""; } };
const saveAdIncome = (raw) => { try { raw === "" ? localStorage.removeItem(AD_INCOME_KEY) : localStorage.setItem(AD_INCOME_KEY, raw); } catch { /* private mode: value just is not remembered */ } };

const topOf = (list) => (Array.isArray(list) && list.length ? Math.max(...list) : NaN);

/** Most points one user can earn in a day, as the form is now (capped by maxDailyPoints when that is set). */
function maxDailyEarn(v) {
  const total = v.videoReward * v.videoDailyLimit + v.scratchDailyLimit * v.scratchMaxPoints + v.spinDailyLimit * topOf(v.spinRewards)
    + v.gameDailyLimit * v.gameMaxReward + topOf(v.checkInRewards);
  return v.maxDailyPoints > 0 ? Math.min(total, v.maxDailyPoints) : total;
}

/** Money view of the current form values, so a wrong point value is visible at once. Rows: [label, value, tone?]. */
function calcRows(v, adIncome) {
  const toTaka = (points) => round(points / v.pointsPerTaka);
  const pointsToTaka = (points) => (v.pointsPerTaka > 0 && Number.isFinite(points) ? taka(toTaka(points)) : "—");
  const withdrawPoints = v.withdrawMinTaka * v.pointsPerTaka;
  const maxEarn = maxDailyEarn(v);
  const earnRow = ["একজন ইউজারের দিনে সর্বোচ্চ আয়", Number.isFinite(maxEarn) ? `${num(maxEarn)} পয়েন্ট · ${pointsToTaka(maxEarn)}` : "—"];
  const rows = [
    ["১০০ পয়েন্ট", pointsToTaka(100)],
    ["১টি ভিডিও", pointsToTaka(v.videoReward)],
    ["দিনে ভিডিও থেকে সর্বোচ্চ", pointsToTaka(v.videoReward * v.videoDailyLimit)],
    ["উইথড্র ন্যূনতম", Number.isFinite(withdrawPoints) ? `${round(withdrawPoints)} পয়েন্ট` : "—"],
    earnRow,
  ];
  const ads = v.videoDailyLimit + (v.scratchNeedsAd ? v.scratchDailyLimit : 0) + v.gameExtraMaxPerDay;
  if (adIncome > 0 && Number.isFinite(ads) && v.pointsPerTaka > 0 && Number.isFinite(maxEarn)) {
    const income = round(ads * adIncome);
    earnRow.push(toTaka(maxEarn) <= income ? "pos" : "neg");
    rows.push(["দিনে বিজ্ঞাপন থেকে আনুমানিক আয়", taka(income)]);
  }
  return rows;
}

/** Same rules the app and firestore.rules rely on. Returns {key: message}. */
function check(v) {
  const cap = v.maxPointsPerWrite;
  const bad = {};
  const rule = (k, ok, msg) => { if (!ok && !(k in bad)) bad[k] = msg; };
  rule("pointsPerTaka", v.pointsPerTaka > 0, "০-এর বেশি হতে হবে");
  rule("checkInRewards", v.checkInRewards.every((n) => n > 0 && n <= cap), `প্রতিটি ০-এর বেশি এবং ${CAP}-এর মধ্যে হতে হবে`);
  rule("spinRewards", v.spinRewards.length >= 2, "কমপক্ষে ২টি সারি দিন");
  rule("spinRewards", v.spinRewards.every((n) => n > 0 && n <= cap), `প্রতিটি পয়েন্ট ০-এর বেশি এবং ${CAP}-এর মধ্যে হতে হবে`);
  rule("spinRewards", v.spinWeights.some((n) => n > 0), "অন্তত একটি ওজন ০-এর বেশি দিন");
  rule("scratchMaxPoints", v.scratchMaxPoints >= v.scratchMinPoints && v.scratchMaxPoints <= cap, `সর্বনিম্নের চেয়ে কম বা ${CAP}-এর বেশি হতে পারে না`);
  rule("videoReward", v.videoReward <= cap, `${CAP}-এর বেশি হতে পারে না`);
  rule("gameMaxReward", v.gameMaxReward <= cap, `${CAP}-এর বেশি হতে পারে না`);
  rule("gameQuestionSeconds", v.gameQuestionSeconds >= 5, "৫ বা বেশি হতে হবে");
  rule("gameMemorySeconds", v.gameMemorySeconds >= 20, "২০ বা বেশি হতে হবে");
  rule("withdrawMaxPerDayTaka", v.withdrawMaxPerDayTaka >= v.withdrawMinTaka, "সর্বনিম্ন টাকার চেয়ে কম হতে পারে না");
  return bad;
}

/** One config_history document: who changed what, with the old and new value of every changed key. */
const historyEntry = (before, changed) => ({
  at: serverTimestamp(),
  by: { uid: auth.currentUser.uid, email: auth.currentUser.email ?? "" },
  changes: Object.fromEntries(Object.entries(changed).map(([k, to]) => [k, { from: before[k] ?? null, to }])),
});

const historyItem = (h, i) => `<div class="hist-item">
  <div class="row between"><b>${esc(dt(h.at))}</b><small>${esc(h.by?.email || h.by?.uid || "")}</small></div>
  <div class="mini">${Object.entries(h.changes ?? {}).map(([k, c]) => `<div><b>${esc(KEY_LABEL[k] ?? k)}</b><br><small>${esc(fmtVal(c.from ?? undefined))}</small> → <b>${esc(fmtVal(c.to))}</b></div>`).join("")}</div>
  <button type="button" class="btn ghost small" data-back="${i}">${icon("undo")} এই মানে ফিরুন</button></div>`;

/** Lists the last changes. The restore button hands that entry's old values to [restore]; the list closes when restore returns true. */
async function openHistory(restore) {
  const m = modal("পরিবর্তনের ইতিহাস", skeleton(3));
  let entries;
  try {
    entries = (await getDocs(query(collection(db, "config_history"), orderBy("at", "desc"), limit(HISTORY_SHOWN)))).docs.map((d) => d.data());
  } catch (e) { return showError(m.el, e); }
  m.el.innerHTML = entries.length ? entries.map(historyItem).join("") : emptyState("history", "এখনো কোনো পরিবর্তন নেই");
  m.el.onclick = (ev) => {
    const back = ev.target.closest("[data-back]");
    if (back && restore(entries[back.dataset.back].changes)) m.close();
  };
}

const pairRow = (reward, weight) => `<div class="pair" data-row>
  <input type="number" min="0" step="1" inputmode="numeric" data-reward value="${esc(reward)}" aria-label="পয়েন্ট">
  <input type="number" min="0" step="1" inputmode="numeric" data-weight value="${esc(weight)}" aria-label="ওজন">
  <b class="pct"></b><button type="button" class="icon-btn" data-del aria-label="সারি মুছুন">${icon("close")}</button></div>`;

/** Asks before saving. With [danger], "সেভ করুন" stays disabled until the CONFIRM word is typed. */
const confirmChanges = (rows, danger) => confirmDialog({
  title: "পরিবর্তন নিশ্চিত করুন",
  body: `<div class="mini">${rows.map(([label, from, to]) => `<div><b>${esc(label)}</b><br><small>${esc(from)}</small> → <b>${esc(to)}</b></div>`).join("")}</div>`,
  yes: "সেভ করুন",
  no: "ফিরুন",
  ...(danger && { word: CONFIRM_WORD, warning: "ঝুঁকিপূর্ণ পরিবর্তন।" }),
});

export default async function config(root) {
  let current;
  try {
    current = (await getDoc(ref)).data() || {};
  } catch (e) { return showError(root, e); }
  let dirty = 0;

  const body = (f, src = current) => {
    const v = src[f.k];
    if (f.type === "bool") return `<label class="check"><input type="checkbox" ${v === true ? "checked" : ""}><span></span></label>`;
    if (f.type === "text") return `<input value="${esc(v ?? "")}" aria-label="${esc(f.label)}">`;
    if (f.type === "int") {
      return `<div class="inp"><input type="number" min="0" step="1" inputmode="numeric" value="${esc(v ?? f.fallback ?? "")}" aria-label="${esc(f.label)}">${f.unit ? `<i>${esc(f.unit)}</i>` : ""}</div>`;
    }
    if (f.type === "week") {
      const days = Array.isArray(v) ? v : [];
      return `<div class="week">${DAYS.map((d, i) => `<label><small>${d}</small><input type="number" min="0" step="1" inputmode="numeric" data-day value="${esc(days[i])}"></label>`).join("")}</div>`;
    }
    const rewards = Array.isArray(src.spinRewards) ? src.spinRewards : [];
    const weights = Array.isArray(src.spinWeights) ? src.spinWeights : [];
    const rows = Array.from({ length: Math.max(rewards.length, weights.length) }, (_, i) => pairRow(rewards[i], weights[i]));
    return `<div class="rows"><div class="pair"><small>পয়েন্ট</small><small>ওজন</small><small>সম্ভাবনা</small><span></span></div>${rows.join("")}</div>
      <button type="button" class="btn ghost small" data-add>${icon("plus")} সারি যোগ</button>`;
  };

  const field = (f) => `<div class="opt${WIDE.has(f.type) ? " full" : ""}${f.danger ? " danger" : ""}" data-f="${f.k}" data-s="${esc(`${f.label} ${keysOf(f).join(" ")} ${f.hint ?? ""}`.toLowerCase())}">
    <div class="lbl"><span class="grow">${f.danger ? `${icon("alert", 16)} ` : ""}${esc(f.label)}</span><button type="button" class="tip" aria-label="সহায়তা">${icon("info", 18)}</button><button type="button" class="undo" aria-label="আগের মানে ফিরুন">${icon("undo", 18)}</button></div>
    <div class="body">${body(f)}</div>
    <small class="help" hidden>${f.hint ? `${esc(f.hint)} ` : ""}<code>${keysOf(f).join(", ")}</code></small>
    <small class="neg" hidden></small></div>`;

  const group = (g) => `<details class="card"${current[g.flag] === true ? " open" : ""}>
    <summary><span class="grow">${icon(g.icon)} ${esc(g.title)}</span>${g.flag ? '<em class="tag bad flag" hidden>চালু</em>' : ""}<em class="badge" hidden></em></summary>
    <div class="opts">${g.fields.map(field).join("")}</div></details>`;

  const groupLink = (g, i) => `<button type="button" class="cfg-nav-item" data-jump="${i}">${icon(g.icon)}<span class="grow">${esc(g.title)}</span><em class="badge" hidden></em></button>`;

  root.innerHTML = `<div class="cfg">
    <nav class="cfg-nav" aria-label="সেটিং গ্রুপ">${GROUPS.map(groupLink).join("")}</nav>
    <div class="cfg-main">
    <p class="hint">ফাঁকা থাকা সংখ্যার ঘর অ্যাপে "config missing" দেখাতে পারে — সব ঘর পূরণ করে সেভ করুন। বিজ্ঞাপনের আয়ের চেয়ে পয়েন্টের মান কম রাখুন।</p>
    <div class="presets" role="group" aria-label="প্রিসেট">${Object.entries(PRESETS).map(([k, [label, factor]]) => `<button type="button" class="btn ghost" data-preset="${k}">${label} <small>${factor}×</small></button>`).join("")}</div>
    <div class="row">${searchBox("সেটিং খুঁজুন (যেমন: ভিডিও, স্পিন, videoReward)", "সেটিং খুঁজুন")}<button type="button" class="btn ghost" id="history">${icon("history")} ইতিহাস</button></div>
    <div class="card"><b>${icon("dashboard")} লাইভ হিসাব</b><div class="kv" id="calc"></div>
      <label class="field"><span>প্রতি বিজ্ঞাপন দেখায় আনুমানিক আয় (৳, ঐচ্ছিক)</span><input id="adIncome" type="number" min="0" step="any" inputmode="decimal" value="${esc(loadAdIncome())}"></label>
      <small class="hint">ধরা হয়: ভিডিও, (বিজ্ঞাপন লাগলে) স্ক্র্যাচ ও বাড়তি গেম রাউন্ড মিলিয়ে দিনের সব বিজ্ঞাপন একই আয় দেয়। মান শুধু এই ব্রাউজারে থাকে।</small></div>
    ${GROUPS.map(group).join("")}
    <div id="none" hidden>${emptyState("search", "কোনো সেটিং পাওয়া যায়নি")}</div>
    </div></div>
    <div class="sticky"><span class="hint" id="cnt"></span><button class="btn ghost" id="undoAll">${icon("undo")} বাতিল</button><button class="btn" id="save">সেভ করুন</button></div>`;

  const cards = [...root.querySelectorAll("details.card")];
  const navItems = [...root.querySelectorAll(".cfg-nav-item")];
  const save = $("#save", root);
  const fieldEl = (k) => $(`[data-f="${k}"]`, root);

  function read(f) {
    const box = fieldEl(f.k);
    const all = (sel) => [...box.querySelectorAll(sel)].map((i) => toInt(i.value));
    if (f.type === "bool") return { values: { [f.k]: $("input", box).checked } };
    if (f.type === "text") return { values: { [f.k]: $("input", box).value.trim() } };
    if (f.type === "int") {
      const n = toInt($("input", box).value);
      return n === null ? { error: BAD_INT } : { values: { [f.k]: n } };
    }
    if (f.type === "week") {
      const days = all("[data-day]");
      return days.includes(null) ? { error: BAD_WEEK } : { values: { [f.k]: days } };
    }
    const spinRewards = all("[data-reward]");
    const spinWeights = all("[data-weight]");
    return [...spinRewards, ...spinWeights].includes(null) ? { error: BAD_SPIN } : { values: { spinRewards, spinWeights } };
  }

  function collect() {
    const values = {};
    const errors = {};
    for (const f of FIELDS) {
      const r = read(f);
      if (r.error) errors[f.k] = r.error;
      else Object.assign(values, r.values);
    }
    return { values, errors };
  }

  const diff = (values) => Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(current[k])));

  const setError = (box, msg) => {
    box.classList.toggle("err", !!msg);
    const el = $(".neg", box);
    el.textContent = msg;
    el.hidden = !msg;
  };

  function reset(f, src = current) {
    const box = fieldEl(f.k);
    $(".body", box).innerHTML = body(f, src);
    setError(box, "");
  }

  /** Puts scaled reward values into the form only. Weights typed in the form are kept; nothing is saved. */
  function applyPreset(factor) {
    const weights = [...fieldEl("spinRewards").querySelectorAll("[data-weight]")].map((i) => i.value);
    const src = { ...current, ...scaleRewards(current, factor), spinWeights: weights };
    REWARD_FIELDS.forEach((f) => reset(f, src));
    refresh();
    toast("পুরস্কারের মান ফর্মে বসেছে — যাচাই করে সেভ করুন");
  }

  /** Puts the old values of a history entry into the form only; nothing is saved. Returns false when there is nothing to restore. */
  function restore(changes) {
    const old = Object.fromEntries(Object.entries(changes ?? {}).filter(([, c]) => c.from != null).map(([k, c]) => [k, c.from]));
    const fields = FIELDS.filter((f) => keysOf(f).some((k) => k in old));
    if (!fields.length) {
      toast("ফেরার মতো পুরনো মান নেই", true);
      return false;
    }
    fields.forEach((f) => reset(f, { ...current, ...old }));
    refresh();
    toast("পুরনো মান ফর্মে বসেছে — যাচাই করে সেভ করুন");
    return true;
  }

  /** Re-draws everything that depends on the current form values. */
  function refresh() {
    const { values, errors } = collect();
    const changed = diff(values);
    dirty = 0;
    for (const f of FIELDS) {
      const on = f.k in errors || keysOf(f).some((k) => k in changed);
      fieldEl(f.k).classList.toggle("chg", on);
      if (on) dirty++;
    }
    GROUPS.forEach((g, i) => {
      const n = g.fields.filter((f) => fieldEl(f.k).classList.contains("chg")).length;
      for (const badge of [$(".badge", cards[i]), $(".badge", navItems[i])]) {
        badge.textContent = n;
        badge.hidden = !n;
      }
      if (g.flag) {
        $(".flag", cards[i]).hidden = values[g.flag] !== true;
        cards[i].classList.toggle("warn", values[g.flag] === true);
      }
    });
    root.querySelectorAll(".check").forEach((c) => ($("span", c).textContent = $("input", c).checked ? "চালু" : "বন্ধ"));
    const rows = $(".rows", root);
    const weights = [...rows.querySelectorAll("[data-weight]")].map((i) => toInt(i.value) ?? 0);
    const sum = weights.reduce((a, b) => a + b, 0);
    rows.querySelectorAll(".pct").forEach((p, i) => (p.textContent = sum ? `${Math.round((weights[i] / sum) * 100)}%` : "—"));
    $("#calc", root).innerHTML = calcRows(values, Number($("#adIncome", root).value)).map(([label, v, tone = ""]) => `<span>${label}</span><b class="${tone}">${v}</b>`).join("");
    $("#cnt", root).textContent = dirty ? `${dirty}টি পরিবর্তন` : "কোনো পরিবর্তন নেই";
  }

  function filter() {
    const q = $("#q", root).value.trim().toLowerCase();
    let any = false;
    for (const [i, card] of cards.entries()) {
      let shown = 0;
      card.querySelectorAll(".opt").forEach((box) => {
        box.hidden = !!q && !box.dataset.s.includes(q);
        if (!box.hidden) shown++;
      });
      card.hidden = !shown;
      navItems[i].hidden = !shown;
      if (q && shown) card.open = true;
      if (shown) any = true;
    }
    $("#none", root).hidden = any;
  }

  root.addEventListener("input", (ev) => {
    if (ev.target.id === "q") return filter();
    if (ev.target.id === "adIncome") saveAdIncome(ev.target.value.trim());
    const box = ev.target.closest(".opt");
    if (box) setError(box, "");
    refresh();
  });

  root.addEventListener("click", (ev) => {
    const preset = ev.target.closest("[data-preset]");
    if (preset) return applyPreset(PRESETS[preset.dataset.preset][1]);
    const jump = ev.target.closest("[data-jump]");
    if (jump) {
      const card = cards[jump.dataset.jump];
      card.open = true;
      return card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const btn = ev.target.closest("button");
    const box = btn?.closest(".opt");
    if (!box) return;
    if (btn.classList.contains("tip")) {
      const help = $(".help", box);
      help.hidden = !help.hidden;
    } else if (btn.classList.contains("undo")) {
      reset(BY_KEY[box.dataset.f]);
      refresh();
    } else if (btn.hasAttribute("data-add")) {
      $(".rows", box).insertAdjacentHTML("beforeend", pairRow("", ""));
      refresh();
    } else if (btn.hasAttribute("data-del")) {
      btn.closest("[data-row]").remove();
      refresh();
    }
  });

  root.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key?.toLowerCase() === "s") {
      ev.preventDefault();
      save.click();
    }
  });

  window.onbeforeunload = (ev) => {
    if (root.isConnected && dirty) ev.preventDefault();
  };

  $("#history", root).onclick = () => openHistory(restore);

  $("#undoAll", root).onclick = () => {
    FIELDS.forEach(reset);
    refresh();
  };

  save.onclick = async () => {
    const { values, errors } = collect();
    const problems = Object.keys(errors).length ? errors : check(values);
    FIELDS.forEach((f) => setError(fieldEl(f.k), problems[f.k] ?? ""));
    const first = FIELDS.find((f) => f.k in problems);
    if (first) {
      const box = fieldEl(first.k);
      if (box.hidden) {
        $("#q", root).value = "";
        filter();
      }
      box.closest("details").open = true;
      box.scrollIntoView({ block: "center", behavior: "smooth" });
      return toast(`${Object.keys(problems).length}টি ঘরে সমস্যা — লাল ঘরগুলো ঠিক করুন`, true);
    }
    const changed = diff(values);
    const fields = FIELDS.filter((f) => keysOf(f).some((k) => k in changed));
    if (!fields.length) return toast("কিছু বদলায়নি");
    const show = (f, src) => keysOf(f).map((k) => fmtVal(src[k])).join(" / ");
    if (!(await confirmChanges(fields.map((f) => [f.label, show(f, current), show(f, values)]), fields.some((f) => f.danger)))) return;
    await run(save, async () => {
      const batch = writeBatch(db);
      batch.set(ref, changed, { merge: true });
      batch.set(doc(collection(db, "config_history")), historyEntry(current, changed));
      await batch.commit();
      current = { ...current, ...changed };
      refresh();
      toast(`${Object.keys(changed).length}টি মান সেভ হয়েছে`);
    });
  };

  refresh();
}
