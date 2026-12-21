import { auth, db, doc, getDoc, getDocs, where, limit, runTransaction, serverTimestamp } from "../fb.js";
import {
  $, esc, num, dt, dayNumber, modal, toast, run, showError, confirmAsk, copy, skeleton, emptyState, taka,
  textMatches, fillChips, searchBox, tabsHtml, markTab, onTab,
} from "../ui.js";
import { icon } from "../icons.js";
import { withdrawRequests } from "../queries.js";

const TABS = [["pending", "অপেক্ষমাণ"], ["approved", "অনুমোদিত"], ["paid", "পেইড"], ["rejected", "বাতিল"]];
const METHODS = { bkash: "bKash", nagad: "Nagad", recharge: "রিচার্জ" };
const REASONS = ["ভুল নম্বর", "সন্দেহজনক কার্যকলাপ", "শর্ত পূরণ হয়নি"];
const METHOD_FILTERS = [["", "সব"], ...Object.entries(METHODS)];
const OTHER_REASON = "অন্য";
const LOAD_LIMIT = 100;
const BULK_MAX = 25;
const TXN_MIN = 3;
const TXN_MAX = 64;
const BULK_LABELS = { approve: "অনুমোদন", reject: "বাতিল", paid: "পেইড" };
/** Which bulk buttons each tab offers; a tab that is missing here has no bulk select. */
const BULK_ACTIONS = { pending: ["approve", "reject"], approved: ["paid"] };
const OPERATORS = { gp: "Grameenphone", robi: "Robi", banglalink: "Banglalink", airtel: "Airtel", teletalk: "Teletalk" };

export default async function withdraw(root) {
  root.innerHTML = `${tabsHtml("status", TABS)}
    <div class="row">${searchBox("নম্বর, নাম, ইমেইল বা UID", "রিকোয়েস্ট খুঁজুন")}</div>
    ${tabsHtml("methods", METHOD_FILTERS)}
    <p class="hint" id="sum" hidden></p>
    <p class="hint" id="limitNote" hidden>সার্চ ও ফিল্টার শুধু লোড-হওয়া প্রথম ${num(LOAD_LIMIT)}টি রিকোয়েস্টের মধ্যে চলছে। বাকিগুলো দেখতে আগে এখানকার রিকোয়েস্ট নিষ্পত্তি করুন।</p>
    <label class="pick" id="allWrap" hidden><input type="checkbox" id="all"> সব বাছুন (সর্বোচ্চ ${BULK_MAX}টি)</label>
    <div id="list"></div>
    <div class="sticky" id="bulk" hidden><span class="hint" id="progress" role="status"></span>${Object.keys(BULK_LABELS).map((k) => `<button class="btn${k === "reject" ? " danger" : ""}" data-bulk="${k}"></button>`).join("")}</div>`;
  const list = $("#list", root);
  const summary = $("#sum", root);
  const limitNote = $("#limitNote", root);
  const allWrap = $("#allWrap", root);
  const bar = $("#bulk", root);
  let items = [];
  let visible = [];
  const people = new Map();
  let status = "pending";
  let method = "";

  async function person(uid) {
    if (!people.has(uid)) people.set(uid, getDoc(doc(db, "users", uid)).then((s) => s.data() || {}));
    return people.get(uid);
  }

  async function load() {
    markTab(root, "status", status);
    list.innerHTML = skeleton();
    items = [];
    summary.hidden = true;
    limitNote.hidden = true;
    allWrap.hidden = true;
    syncBulk();
    try {
      const snap = await getDocs(withdrawRequests(where("status", "==", status), limit(LOAD_LIMIT)));
      const loaded = snap.docs
        .map((d) => ({ ref: d.ref, id: d.id, uid: d.ref.parent.parent.id, ...d.data() }))
        .sort((a, b) => (status === "pending" ? 1 : -1) * ((a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)));
      if (!loaded.length) { list.innerHTML = emptyState("withdraw", "কোনো রিকোয়েস্ট নেই"); return; }
      const users = await Promise.all(loaded.map((r) => person(r.uid)));
      items = loaded.map((r, i) => ({ ...r, user: users[i] }));
      render();
    } catch (e) {
      showError(list, e);
    }
  }

  /** Applies the search box and method filter to the loaded requests and draws the result. */
  function render() {
    const keep = new Set(pickedBoxes().map((b) => b.dataset.pick));
    visible = items.filter((r) => matches(r, $("#q", root).value, method));
    summary.textContent = summaryText(items, visible);
    summary.hidden = false;
    limitNote.hidden = items.length < LOAD_LIMIT;
    allWrap.hidden = !BULK_ACTIONS[status] || !visible.length;
    list.innerHTML = visible.length ? visible.map(card).join("") : emptyState("search", "কোনো মিল পাওয়া যায়নি");
    list.querySelectorAll("[data-act]").forEach((b) => {
      const r = items.find((x) => x.id === b.dataset.id);
      b.onclick = () => act(b, b.dataset.act, r);
    });
    list.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => copy(b.dataset.copy)));
    list.querySelectorAll("[data-pick]").forEach((b) => (b.checked = keep.has(b.dataset.pick)));
    syncBulk();
  }

  const pickedBoxes = () => [...list.querySelectorAll("[data-pick]:checked")];

  /** Shows the bottom action bar (with counts) only while something is picked. */
  function syncBulk() {
    const n = pickedBoxes().length;
    bar.hidden = !n;
    bar.querySelectorAll("[data-bulk]").forEach((b) => {
      b.hidden = !BULK_ACTIONS[status]?.includes(b.dataset.bulk);
      b.textContent = `${BULK_LABELS[b.dataset.bulk]} (${num(n)})`;
    });
    $("#all", root).checked = n > 0 && n === Math.min(visible.length, BULK_MAX);
  }

  function card(r) {
    const u = r.user;
    const how = r.method === "recharge" ? `রিচার্জ · ${OPERATORS[r.operator] || r.operator}` : METHODS[r.method] || r.method;
    const buttons = {
      pending: `<button class="btn" data-act="approve" data-id="${esc(r.id)}">অনুমোদন</button><button class="btn danger" data-act="reject" data-id="${esc(r.id)}">বাতিল</button>`,
      approved: `<button class="btn" data-act="paid" data-id="${esc(r.id)}">পেইড মার্ক করুন</button>`,
    }[r.status] || "";
    const amount = `<b class="amount">${taka(r.taka)}</b>`;
    const head = BULK_ACTIONS[r.status] ? `<label class="pick"><input type="checkbox" data-pick="${esc(r.id)}" aria-label="বাছুন">${amount}</label>` : amount;
    return `<div class="card"><div class="row between">${head}<span class="tag">${esc(how)}</span></div>
      <button class="btn ghost small mono" data-copy="${esc(r.number)}" aria-label="নম্বর কপি করুন">${esc(r.number)} ${icon("copy", 16)}</button>
      <div class="kv"><span>ইউজার</span><b>${esc(u.name || r.uid)}<br><small>${esc(u.email || "")}</small></b>
      <span>পয়েন্ট</span><b>${num(r.points)} <small>(ব্যালেন্স ${num(u.points)})</small></b>
      <span>সময়</span><b>${dt(r.createdAt)}</b>${r.reason ? `<span>কারণ</span><b>${esc(r.reason)}</b>` : ""}${r.txnId ? `<span>ট্রানজ্যাকশন আইডি</span><b><button class="btn ghost small mono" data-copy="${esc(r.txnId)}" aria-label="ট্রানজ্যাকশন আইডি কপি করুন">${esc(r.txnId)} ${icon("copy", 16)}</button></b>` : ""}</div>
      <div class="row">${buttons}</div></div>`;
  }

  async function act(button, kind, r) {
    if (kind === "reject") return rejectDialog([r]);
    if (kind === "paid") return paidDialog([r]);
    if (!(await confirmAsk("অনুমোদন করবেন? (টাকা পাঠানোর পর পেইড মার্ক করবেন)"))) return;
    await run(button, async () => {
      await decide(r, "approved", {});
      toast("হয়েছে");
      load();
    });
  }

  /** Runs decide() one request at a time, so every request keeps its own transaction. A failure does not stop the rest. [jobs] is a list of [request, fields]. */
  async function decideAll(jobs, next) {
    bar.inert = true;
    let failed = 0;
    for (const [i, [r, fields]] of jobs.entries()) {
      $("#progress", bar).textContent = `${num(i + 1)}/${num(jobs.length)}`;
      try {
        await decide(r, next, fields);
      } catch (e) {
        failed++;
        console.error(e);
      }
    }
    $("#progress", bar).textContent = "";
    bar.inert = false;
    toast(`${num(jobs.length - failed)} সফল, ${num(failed)} ব্যর্থ`, failed > 0);
    load();
  }

  async function bulk(kind) {
    const picked = pickedBoxes().map((b) => items.find((x) => x.id === b.dataset.pick));
    if (kind === "reject") return rejectDialog(picked);
    if (kind === "paid") return paidDialog(picked);
    if (await confirmAsk(`${num(picked.length)}টি রিকোয়েস্ট অনুমোদন করবেন? (টাকা পাঠানোর পর পেইড মার্ক করবেন)`)) decideAll(picked.map((r) => [r, {}]), "approved");
  }

  /** Asks for one reason and rejects every request in [requests] with it. */
  function rejectDialog(requests) {
    const m = modal("বাতিলের কারণ", `<div class="row" id="chips"></div><textarea id="why" rows="3" placeholder="ইউজার এই কারণটা দেখবে"></textarea><div class="row end"><button class="btn danger" id="ok">বাতিল করুন (${requests.length > 1 ? `${num(requests.length)}টি, ` : ""}পয়েন্ট ফেরত যাবে)</button></div>`);
    fillChips($("#chips", m.el), $("#why", m.el), [...REASONS.map((text) => ({ label: text, text })), { label: OTHER_REASON, text: "" }]);
    $("#ok", m.el).onclick = (ev) => {
      const reason = $("#why", m.el).value.trim();
      if (reason.length < 3) return toast("কারণ লিখুন", true);
      if (requests.length > 1) {
        m.close();
        return decideAll(requests.map((r) => [r, { reason }]), "rejected");
      }
      return run(ev.target, async () => {
        await decide(requests[0], "rejected", { reason });
        m.close();
        toast("বাতিল হয়েছে, পয়েন্ট ফেরত গেছে");
        load();
      });
    };
  }

  /** Asks for a transaction ID per request (shown with its amount and number) and marks them all paid. This dialog is the only confirmation. */
  function paidDialog(requests) {
    const rows = requests.map((r) => `<label class="txn"><span>${esc(taka(r.taka))} · ${esc(r.number)} · ${esc(r.user.name || r.uid)}</span><input data-txn="${esc(r.id)}" maxlength="${TXN_MAX}" placeholder="ট্রানজ্যাকশন আইডি / রেফারেন্স" autocomplete="off"></label>`).join("");
    const m = modal("পেইড মার্ক করুন", `${rows}<div class="row end"><button class="btn" id="ok">পেইড মার্ক করুন${requests.length > 1 ? ` (${num(requests.length)}টি)` : ""}</button></div>`);
    $("#ok", m.el).onclick = (ev) => {
      const jobs = requests.map((r) => [r, { txnId: $(`[data-txn="${CSS.escape(r.id)}"]`, m.el).value.trim() }]);
      const missing = jobs.find(([, f]) => f.txnId.length < TXN_MIN);
      if (missing) {
        $(`[data-txn="${CSS.escape(missing[0].id)}"]`, m.el).focus();
        return toast(`প্রতিটি ট্রানজ্যাকশন আইডি লিখুন (কমপক্ষে ${num(TXN_MIN)} অক্ষর)`, true);
      }
      if (jobs.length > 1) {
        m.close();
        return decideAll(jobs, "paid");
      }
      return run(ev.target, async () => {
        await decide(requests[0], "paid", jobs[0][1]);
        m.close();
        toast("পেইড মার্ক হয়েছে");
        load();
      });
    };
  }

  root.addEventListener("change", (ev) => {
    const box = ev.target;
    if (box.id === "all") {
      list.querySelectorAll("[data-pick]").forEach((b, i) => (b.checked = box.checked && i < BULK_MAX));
    } else if (box.dataset.pick && pickedBoxes().length > BULK_MAX) {
      box.checked = false;
      toast(`একসাথে সর্বোচ্চ ${BULK_MAX}টি বাছা যায়`, true);
    }
    syncBulk();
  });
  bar.onclick = (ev) => {
    const btn = ev.target.closest("[data-bulk]");
    if (btn) bulk(btn.dataset.bulk);
  };

  onTab(root, "status", (value) => {
    status = value;
    load();
  });
  onTab(root, "methods", (value) => {
    method = value;
    markTab(root, "methods", method);
    if (items.length) render();
  });
  $("#q", root).oninput = () => items.length && render();

  markTab(root, "methods", method);
  load();
}

/** True when [r] has the chosen method and [term] appears in its number, user name, email or UID (case-insensitive). */
function matches(r, term, method) {
  if (method && r.method !== method) return false;
  return textMatches([r.number, r.user.name, r.user.email, r.uid], term);
}

/** "মোট X টি রিকোয়েস্ট · ৳Y", or "N টির মধ্যে X টি ..." while a filter hides some of them. */
function summaryText(all, shown) {
  const sum = taka(shown.reduce((total, r) => total + (r.taka || 0), 0));
  const count = shown.length === all.length ? `মোট ${num(shown.length)}টি` : `${num(all.length)}টির মধ্যে ${num(shown.length)}টি`;
  return `${count} রিকোয়েস্ট · ${sum}`;
}

/** One transaction: request status, the user's pending flag, (on reject) the refund and (on first paid) the referral activation. [fields] is { reason } for approve/reject or { txnId } for paid. */
async function decide(r, next, fields) {
  const userRef = doc(db, "users", r.uid);
  await runTransaction(db, async (tx) => {
    const reqSnap = await tx.get(r.ref);
    const userSnap = await tx.get(userRef);
    const req = reqSnap.data();
    const from = req.status;
    if ((next === "paid" && from !== "approved") || (next !== "paid" && from !== "pending")) {
      throw new Error("রিকোয়েস্টের অবস্থা বদলে গেছে, পেজ রিফ্রেশ করুন");
    }
    const user = userSnap.data();
    tx.update(r.ref, { status: next, reason: "", ...fields, decidedAt: serverTimestamp(), decidedBy: auth.currentUser.uid });
    // The first paid withdrawal switches on the referral commission of this user's inviters.
    if (next === "paid" && user.referredBy && !user.referralActive) tx.update(userRef, { referralActive: true });
    if (next === "approved" || next === "rejected") {
      const changes = {};
      if (user.pendingWithdraw === r.id) changes.pendingWithdraw = "";
      if (next === "rejected") {
        changes.points = (user.points || 0) + req.points;
        if (user.withdrawDay === dayNumber()) changes.withdrawDayTaka = Math.max(0, (user.withdrawDayTaka || 0) - req.taka);
        tx.set(doc(userRef, "point_history", "refund_" + r.id), {
          source: "refund", points: req.points, reason: "withdraw rejected", by: auth.currentUser.uid, createdAt: serverTimestamp(),
        });
      }
      if (Object.keys(changes).length) tx.update(userRef, changes);
    }
  });
}
