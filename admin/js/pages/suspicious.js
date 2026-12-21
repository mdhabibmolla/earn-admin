import { getDocs, where, orderBy, limit } from "../fb.js";
import { $, esc, num, dayNumber, showError, skeleton, emptyState, run } from "../ui.js";
import { icon } from "../icons.js";
import { RISK_FLAGS, riskNames } from "../risk.js";
import { usersQuery, RISKY_USERS } from "../queries.js";
import { openUser, setBlocked } from "./users.js";

const RISK_LIMIT = 50;
const TOP_LIMIT = 20;

/** A row has two separate buttons side by side: one opens the user, one blocks or unblocks. */
function rowHtml(d, { note, side }) {
  const u = d.data();
  return `<div class="row between"><button class="item grow" data-open="${esc(d.id)}"><span class="grow"><b>${esc(u.name || "(নামহীন)")}</b>${u.blocked ? ' <em class="tag bad">ব্লকড</em>' : ""}<br><small>${esc(u.email)}</small>${note ? `<br><b class="neg">${esc(note(u))}</b>` : ""}</span>${side ? `<span class="right">${side(u)}</span>` : ""}</button>
    <button class="btn small ${u.blocked ? "ghost" : "danger"}" data-block="${esc(d.id)}" data-blocked="${u.blocked ? 1 : ""}">${u.blocked ? "আনব্লক" : "ব্লক করুন"}</button></div>`;
}

const legendHtml = () =>
  `<p class="hint">${Object.values(RISK_FLAGS).map((f) => `<b>${esc(f.name)}:</b> ${esc(f.about)}`).join("<br>")}</p>`;

// Two lists to review by hand. Neither blocks anyone by itself.
export default async function suspicious(root) {
  root.innerHTML = `<p class="hint">সংকেতগুলো অ্যাপ নিজে পাঠায় (ভুল হতে পারে)। "আজকের শীর্ষ আয়" থেকে অস্বাভাবিক বেশি আয় ধরা যায়। সারিতে ট্যাপ করে ইউজার দেখুন, দরকারে পাশের "ব্লক করুন" বোতাম চাপুন।</p>
    <h4>${icon("alert")} ঝুঁকির সংকেত পাওয়া ইউজার</h4>${legendHtml()}<div id="risk">${skeleton(2)}</div>
    <h4>${icon("wallet")} আজকের শীর্ষ আয়</h4><div id="top">${skeleton(2)}</div>`;

  const fill = async (sel, q, parts, empty) => {
    const box = $(sel, root);
    try {
      const snap = await getDocs(q);
      box.innerHTML = snap.docs.length ? snap.docs.map((d) => rowHtml(d, parts)).join("") : empty;
    } catch (e) {
      showError(box, e);
    }
  };
  // A user can be on both lists, so both are read again after a change.
  const load = () => Promise.all([
    fill("#risk", usersQuery(...RISKY_USERS, limit(RISK_LIMIT)),
      { note: (u) => riskNames(u.riskFlags) }, emptyState("alert", "ঝুঁকির সংকেত পাওয়া কোনো ইউজার নেই")),
    fill("#top", usersQuery(where("todayDay", "==", dayNumber()), orderBy("todayPoints", "desc"), limit(TOP_LIMIT)),
      { side: (u) => `<b>${num(u.todayPoints)}</b><br><small>আজ</small>` }, emptyState("wallet", "আজ এখনো কারও আয় নেই")),
  ]);

  root.onclick = (ev) => {
    const block = ev.target.closest("[data-block]");
    if (block) {
      return run(block, async () => {
        if (await setBlocked(block.dataset.block, !block.dataset.blocked)) await load();
      });
    }
    const open = ev.target.closest("[data-open]");
    if (open) openUser(open.dataset.open, load);
  };
  await load();
}
