import { where, Timestamp } from "../fb.js";
import { esc, num, taka, DAY_MS, dayNumber, dayStartMs, errorHtml, showError, skeleton, emptyState, run } from "../ui.js";
import { icon } from "../icons.js";
import { countOf, sumOf, usersQuery, withdrawRequests, pendingWithdrawCount, openSupportCount, paidTaka } from "../queries.js";

const dayStart = (n) => Timestamp.fromMillis(dayStartMs(n));

// big: the four action cards on top. todo: red badge while the number is above zero.
// Each card loads on its own, so one missing index does not hide the rest.
const CARDS = [
  { big: true, icon: "users", label: "আজকের নতুন ইউজার", load: () => countOf(usersQuery(where("createdAt", ">=", dayStart(dayNumber())))) },
  { big: true, icon: "withdraw", label: "অপেক্ষমাণ উইথড্র", href: "#withdraw", todo: true,
    load: pendingWithdrawCount },
  { big: true, icon: "wallet", label: "আজকের মোট পয়েন্ট", load: () => sumOf(usersQuery(where("todayDay", "==", dayNumber())), "todayPoints") },
  { big: true, icon: "alert", label: "সন্দেহজনক অ্যাকাউন্ট", href: "#suspicious", todo: true, load: () => countOf(usersQuery(where("riskLevel", ">", 0))) },
  { label: "মোট ইউজার", load: () => countOf(usersQuery()) },
  { label: "ব্লকড ইউজার", load: () => countOf(usersQuery(where("blocked", "==", true))) },
  { label: "মোট দেওয়া পয়েন্ট", load: () => sumOf(usersQuery(), "totalEarned") },
  { label: "ইউজারদের হাতে থাকা পয়েন্ট", load: () => sumOf(usersQuery(), "points") },
  { label: "নতুন সাপোর্ট মেসেজ", href: "#support", load: openSupportCount },
];

const card = (c, i) => {
  const tag = c.href ? `a href="${c.href}"` : "div";
  return `<${tag} class="card stat${c.big ? " big" : ""}">
    <div class="stat-head"><small>${esc(c.label)}</small>${c.icon ? icon(c.icon) : ""}</div>
    <b id="s${i}">…</b>${c.todo ? `<em class="badge bad" id="t${i}" hidden>কাজ বাকি</em>` : ""}<span id="e${i}"></span></${c.href ? "a" : "div"}>`;
};

// Last 7 days. Each chart is loaded once per day and kept until "রিফ্রেশ": the first costs 7 x 2 count queries, the second 7 sum queries.
const WEEK = 7;
let weekCache = null; // { day, data: Map(chart -> rows) }

// A chart has one or more series; each series loads one number for one day (from start up to end).
const CHARTS = [
  {
    title: "গত ৭ দিন",
    empty: "গত ৭ দিনে কোনো নতুন ইউজার বা উইথড্র রিকোয়েস্ট নেই",
    series: [
      { cls: "u", name: "নতুন ইউজার", format: num,
        load: (start, end) => countOf(usersQuery(where("createdAt", ">=", start), where("createdAt", "<", end))) },
      { cls: "w", name: "উইথড্র রিকোয়েস্ট", format: num,
        load: (start, end) => countOf(withdrawRequests(where("createdAt", ">=", start), where("createdAt", "<", end))) },
    ],
  },
  {
    title: "শেষ ৭ দিনে পরিশোধিত টাকা",
    empty: "গত ৭ দিনে কোনো টাকা পরিশোধ করা হয়নি",
    series: [{ cls: "p", name: "পরিশোধিত টাকা", format: taka, load: paidTaka }],
  },
];

const dayLabel = (n) => {
  const d = new Date(n * DAY_MS);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};

/** Rows like { label, values: [one number per series] }, oldest day first. */
function weekData(chart, today) {
  const days = Array.from({ length: WEEK }, (_, i) => today - WEEK + 1 + i);
  return Promise.all(days.map(async (n) => ({
    label: dayLabel(n),
    values: await Promise.all(chart.series.map((s) => s.load(dayStart(n), dayStart(n + 1)))),
  })));
}

const W = 336, H = 170, TOP = 16, BOTTOM = 22, BAR = 16, BAR_GAP = 2;

function chartSvg({ title, series }, rows) {
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  const slot = W / rows.length;
  const base = H - BOTTOM;
  const group = series.length * (BAR + BAR_GAP) - BAR_GAP;
  const bar = (value, x, { cls, name, format }) => {
    const h = (value / max) * (base - TOP);
    return `<rect class="${cls}" x="${x}" y="${base - h}" width="${BAR}" height="${h}" rx="3"><title>${name}: ${format(value)}</title></rect>${value ? `<text x="${x + BAR / 2}" y="${base - h - 4}">${format(value)}</text>` : ""}`;
  };
  const columns = rows.map((r, i) => {
    const center = i * slot + slot / 2;
    const bars = series.map((s, j) => bar(r.values[j], center - group / 2 + j * (BAR + BAR_GAP), s)).join("");
    return `${bars}<text x="${center}" y="${H - 6}">${r.label}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}: বার চার্ট">${columns}<line x1="0" x2="${W}" y1="${base}" y2="${base}"/></svg>`;
}

const chartCard = ({ title, series }, i) => `<div class="card chart"><b>${title}</b>
  <div class="chart-legend">${series.map((s) => `<span class="key ${s.cls}">${s.name}</span>`).join("")}</div>
  <div id="c${i}">${skeleton(1)}</div></div>`;

async function loadChart(root, chart, i) {
  const today = dayNumber();
  if (weekCache?.day !== today) weekCache = { day: today, data: new Map() };
  const cache = weekCache;
  const box = root.querySelector(`#c${i}`);
  try {
    const rows = cache.data.get(chart) ?? await weekData(chart, today);
    if (cache !== weekCache) return; // refreshed meanwhile: the newer load draws the chart
    cache.data.set(chart, rows);
    box.innerHTML = rows.some((r) => r.values.some(Boolean))
      ? chartSvg(chart, rows)
      : emptyState("dashboard", chart.empty);
  } catch (e) {
    showError(box, e);
  }
}

const loadCharts = (root) => Promise.all(CHARTS.map((chart, i) => loadChart(root, chart, i)));

async function loadCard(root, c, i) {
  const value = root.querySelector(`#s${i}`);
  const error = root.querySelector(`#e${i}`);
  try {
    const n = await c.load();
    value.textContent = num(n);
    error.innerHTML = "";
    if (c.todo) root.querySelector(`#t${i}`).hidden = !(n > 0);
  } catch (e) {
    value.textContent = "—";
    error.innerHTML = `<div class="err small">${errorHtml(e)}</div>`;
  }
}

const grid = (big) => `<div class="grid">${CARDS.map((c, i) => (!!c.big === big ? card(c, i) : "")).join("")}</div>`;

export default async function dashboard(root) {
  root.innerHTML = `<div class="row end"><button class="btn ghost small" id="refresh">রিফ্রেশ</button></div>
    ${grid(true)}${grid(false)}${CHARTS.map(chartCard).join("")}
    <p class="hint">সংখ্যাগুলো Firestore aggregate query থেকে আসে (খরচ খুব কম)। কার্ডগুলো প্রতি মিনিটে নিজে থেকে হালনাগাদ হয়; চার্টসহ সব নতুন করে আনতে "রিফ্রেশ" চাপুন। কার্ড ট্যাপ করলে সংশ্লিষ্ট পেজে যাবেন। লাল "কাজ বাকি" ব্যাজ মানে সেখানে দেখার মতো কিছু আছে।</p>`;

  // A tick or tap that arrives while the cards are still loading joins that load.
  let loading = null;
  const loadCards = () => (loading ??= Promise.all(CARDS.map((c, i) => loadCard(root, c, i))).finally(() => (loading = null)));

  const refreshButton = root.querySelector("#refresh");
  refreshButton.onclick = () => run(refreshButton, () => {
    weekCache = null;
    return Promise.all([loadCards(), loadCharts(root)]);
  });

  // Same beat as the menu badges (alerts.js). The listener removes itself once this page is gone.
  const onTick = () => (root.isConnected ? loadCards() : document.removeEventListener("admin:tick", onTick));
  document.addEventListener("admin:tick", onTick);

  loadCards().then(() => loadCharts(root)); // after the cards, so a slow chart never holds them back
}
