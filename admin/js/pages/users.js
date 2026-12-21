import {
  auth, db, collection, doc, getDoc, getDocs, query, where, orderBy, limit, startAfter,
  runTransaction, writeBatch, serverTimestamp, setDoc, deleteDoc, documentId,
} from "../fb.js";
import { $, esc, num, dt, modal, toast, run, showError, confirmAsk, copy, confirmDialog, skeleton, emptyState, taka, searchBox, tabsHtml, markTab, onTab } from "../ui.js";
import { riskNames } from "../risk.js";
import { usersQuery, RISKY_USERS } from "../queries.js";

const PAGE = 25; // also the most UIDs one note lookup asks for; Firestore "in" takes up to 30
const NOTE_MAX = 500;
const CODE_MATCHES = 5; // referral codes are unique; a few results are plenty
const HISTORY_SHOWN = 15;
const WITHDRAWS_SHOWN = 10;
const BATCH = 400; // Firestore allows 500 writes in one batch
const DEVICE_SHORT = 10;
const DEVICE_LONG = 16;
/** Filter chips. Each one is the constraints of its list query; "আরও দেখুন" pages every one the same way. */
const FILTERS = {
  all: { label: "সব", constraints: [orderBy("createdAt", "desc")] },
  blocked: { label: "ব্লকড", constraints: [where("blocked", "==", true), orderBy("createdAt", "desc")] },
  risky: { label: "ঝুঁকিপূর্ণ", constraints: RISKY_USERS },
  pending: { label: "অপেক্ষমাণ উইথড্র আছে", constraints: [where("pendingWithdraw", ">", ""), orderBy("pendingWithdraw")] },
};
const SOURCE_NAMES = {
  checkin: "চেক-ইন", video: "ভিডিও", scratch: "স্ক্র্যাচ", spin: "স্পিন", withdraw: "উইথড্র",
  refund: "ফেরত", referral_bonus: "রেফার বোনাস", referral_invite: "রেফার ইনভাইট", referral_l1: "রেফার কমিশন (১)", referral_l2: "রেফার কমিশন (২)", admin_adjust: "অ্যাডমিন অ্যাডজাস্ট",
};

const prefix = (field, value) =>
  getDocs(usersQuery(where(field, ">=", value), where(field, "<=", value + "\uf8ff"), limit(PAGE)));

const listQuery = (filter, cursor) =>
  usersQuery(...FILTERS[filter].constraints, ...(cursor ? [startAfter(cursor)] : []), limit(PAGE));

// Admin notes live outside users/{uid}: a user can read their whole own document, and rules cannot hide one field.
const noteRef = (uid) => doc(db, "admin_notes", uid);

/** The UIDs among [docs] that have a note. A failure only hides the marks, never the list. */
async function notedUids(docs) {
  if (!docs.length) return new Set();
  try {
    const snap = await getDocs(query(collection(db, "admin_notes"), where(documentId(), "in", docs.map((d) => d.id))));
    return new Set(snap.docs.map((d) => d.id));
  } catch (e) {
    console.error(e);
    return new Set();
  }
}

/** UID, email, referral code or name, each a cheap indexed lookup. Name and email match only from the start; Firestore has no "contains". */
async function findUsers(text) {
  if (/^[A-Za-z0-9]{20,}$/.test(text)) {
    const one = await getDoc(doc(db, "users", text));
    return one.exists() ? [one] : [];
  }
  if (text.includes("@")) return (await prefix("email", text.toLowerCase())).docs;
  if (text.length === 8) {
    const byCode = (await getDocs(usersQuery(where("referralCode", "==", text.toUpperCase()), limit(CODE_MATCHES)))).docs;
    if (byCode.length) return byCode;
  }
  const byName = (await prefix("name", text)).docs;
  return byName.length ? byName : (await prefix("email", text.toLowerCase())).docs;
}

export default async function users(root) {
  root.innerHTML = `
    <div class="row">${searchBox("ইমেইল, নাম (শুরুর অংশ), রেফার কোড বা UID", "ইউজার খুঁজুন")}<button class="btn" id="go">খুঁজুন</button></div>
    ${tabsHtml("filters", Object.entries(FILTERS).map(([k, f]) => [k, f.label]))}
    <div class="row"><button class="btn ghost small" id="unlock">ডিলিট-হওয়া ইউজারের ফোন আনলক</button><button class="btn ghost small" id="requests">ফোন রিসেট অনুরোধ</button></div>
    <div id="list"></div><div class="row center"><button class="btn ghost" id="more" hidden>আরও দেখুন</button></div>`;
  const list = $("#list", root);
  const more = $("#more", root);
  let cursor = null;
  let filter = "all";
  let term = ""; // the searched text; empty while a filter list is shown
  let token = 0; // bumped on every fresh list, so a slow older answer is dropped

  const rowHtml = (d, noted) => {
    const u = d.data();
    return `<button class="item" data-id="${esc(d.id)}"><span class="av">${esc((u.name || "?").slice(0, 1).toUpperCase())}</span>
      <span class="grow"><b>${esc(u.name || "(নামহীন)")}</b>${u.blocked ? ' <em class="tag bad">ব্লকড</em>' : ""}${noted ? ' <em class="tag">নোট</em>' : ""}<br><small>${esc(u.email)}</small><br><small>জয়েন ${dt(u.createdAt)}</small></span>
      <span class="right"><b>${num(u.points)}</b><br><small>পয়েন্ট</small></span></button>`;
  };

  /** Draws the search result, or the current filter's list; [reset] false adds the next page. */
  async function load(reset) {
    if (reset) {
      token++;
      cursor = null;
      list.innerHTML = skeleton();
      more.hidden = true;
      markTab(root, "filters", filter);
    }
    const mine = token;
    try {
      const docs = term ? await findUsers(term) : (await getDocs(listQuery(filter, cursor))).docs;
      const noted = await notedUids(docs);
      if (mine !== token) return;
      cursor = docs.at(-1) ?? cursor;
      more.hidden = !!term || docs.length < PAGE;
      if (reset) list.innerHTML = docs.length ? "" : emptyState("search", "কোনো ইউজার পাওয়া যায়নি");
      list.insertAdjacentHTML("beforeend", docs.map((d) => rowHtml(d, noted.has(d.id))).join(""));
    } catch (e) {
      if (mine === token) showError(list, e);
    }
  }

  /** A search comes first: it puts the chips back to "সব". */
  function search() {
    term = $("#q", root).value.trim();
    if (term) filter = "all";
    load(true);
  }

  $("#go", root).onclick = search;
  $("#unlock", root).onclick = unlockDialog;
  $("#requests", root).onclick = requestsDialog;
  $("#q", root).onkeydown = (ev) => ev.key === "Enter" && search();
  onTab(root, "filters", (value) => {
    filter = value;
    term = $("#q", root).value = "";
    load(true);
  });
  more.onclick = () => run(more, () => load(false));
  list.onclick = (ev) => {
    const item = ev.target.closest(".item");
    if (item) openUser(item.dataset.id, () => load(true));
  };
  load(true);
}

/**
 * Account deletion keeps devices/{hash}, so that phone stays tied to the old UID.
 * Frees it. Existing users are handled by "ফোন রিসেট", which also clears users.deviceId.
 */
function unlockDialog() {
  const m = modal("ফোন আনলক", `<p class="hint">ডিলিট-হওয়া ইউজারের UID দিন (উইথড্র কার্ডে নামের জায়গায় দেখায়)।</p>
    <div class="row"><input id="oldUid" placeholder="UID" aria-label="UID" autocomplete="off"><button class="btn" id="find">খুঁজুন</button></div><div id="found"></div>`);
  const found = $("#found", m.el);

  $("#find", m.el).onclick = (ev) => run(ev.target, async () => {
    const uid = $("#oldUid", m.el).value.trim();
    if (!/^[A-Za-z0-9]{20,}$/.test(uid)) return toast("সঠিক UID দিন", true);
    found.innerHTML = "";
    if ((await getDoc(doc(db, "users", uid))).exists()) return toast("এই ইউজার এখনো আছে — তার পেজ থেকে ফোন রিসেট করুন", true);
    const phones = (await getDocs(query(collection(db, "devices"), where("uid", "==", uid)))).docs;
    if (!phones.length) {
      found.innerHTML = emptyState("search", "এই UID-এর সাথে কোনো ফোন বাঁধা নেই");
      return;
    }
    found.innerHTML = `<div class="mini">${phones.map((d) => `<div class="mono">${esc(d.id.slice(0, DEVICE_LONG))}…<br><small>বাঁধা হয়েছে ${dt(d.data().createdAt)}</small></div>`).join("")}</div>
      <div class="row end"><button class="btn danger" id="free">আনলক করুন</button></div>`;
    $("#free", found).onclick = (e) => run(e.target, async () => {
      if (!(await confirmAsk("এই ফোনের বাঁধন মুছবেন? এরপর ওই ফোনে অন্য অ্যাকাউন্ট আয় করতে পারবে।"))) return;
      const batch = writeBatch(db);
      phones.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      m.close();
      toast("ফোন আনলক হয়েছে");
    });
  });
}

/** Frees a phone inside [batch]. [ownerRef] is its account, or null when that account is deleted. */
function freePhone(batch, hash, ownerRef) {
  batch.delete(doc(db, "devices", hash));
  if (ownerRef) batch.update(ownerRef, { deviceId: "" });
}

/** Removes every record of [uid], including the phone tie. The sign-in login itself stays. */
async function deleteUser(uid, user) {
  const ref = doc(db, "users", uid);
  const where_ = async (name, field) => (await getDocs(query(collection(db, name), where(field, "==", uid)))).docs.map((d) => d.ref);
  const all = async (name) => (await getDocs(collection(ref, name))).docs.map((d) => d.ref);
  const refs = (await Promise.all([
    all("point_history"), all("withdraw_requests"),
    where_("devices", "uid"), where_("reset_requests", "uid"),
    where_("support_messages", "uid"), where_("referrals", "referee"),
  ])).flat();
  refs.push(doc(db, "leaderboard", uid), noteRef(uid));
  if (user.referralCode) refs.push(doc(db, "referral_codes", user.referralCode));
  refs.push(ref); // last, so a failed run can be repeated from the same page
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = writeBatch(db);
    refs.slice(i, i + BATCH).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

/** Pending requests, each with the new account and the phone's old account side by side. */
function requestsDialog() {
  const m = modal("ফোন রিসেট অনুরোধ", skeleton());
  const body = m.el;
  const userOf = async (uid) => (uid ? (await getDoc(doc(db, "users", uid))).data() : undefined);

  const card = (title, uid, u) => `<p><small>${title}</small><br>${u
    ? `<button class="btn ghost small" data-open="${esc(uid)}">${esc(u.name || "(নামহীন)")}</button><br>${esc(u.email)}<br>
      <small>${u.blocked ? '<em class="tag bad">ব্লকড</em> ' : ""}ঝুঁকি: ${esc(riskNames(u.riskFlags) || "নেই")} · মোট আয়: ${num(u.totalEarned)} · জয়েন: ${dt(u.createdAt)}</small>`
    : "অ্যাকাউন্ট ডিলিট হয়ে গেছে"}</p>`;

  async function draw() {
    try {
      const pending = (await getDocs(query(collection(db, "reset_requests"), where("status", "==", "pending"), limit(PAGE)))).docs;
      const items = await Promise.all(pending.map(async (d) => {
        const { uid, resets = 0, reason, note } = d.data();
        const why = { lost: "আগের Gmail হারিয়ে গেছে", deleted: "আগের অ্যাকাউন্ট ডিলিট করেছি", used: "পুরোনো ফোন কিনেছি", other: "অন্য কারণ" }[reason] || "—";
        const oldUid = (await getDoc(doc(db, "devices", d.id))).data()?.uid;
        const [fresh, old] = await Promise.all([userOf(uid), userOf(oldUid)]);
        return { d, oldUid, old, resets, html: `<div>${card("নতুন অ্যাকাউন্ট", uid, fresh)}${card("পুরোনো অ্যাকাউন্ট", oldUid, old)}
          <p><small>এই ফোন আগে রিসেট হয়েছে: ${num(resets)} বার</small></p>
          <p>কারণ: ${why}${note ? `<br>${esc(note)}` : ""}</p>
          <div class="row end"><select data-why="${esc(d.id)}" aria-label="বাতিলের কারণ"><option value="proof">প্রমাণ মেলেনি</option><option value="active">আগের অ্যাকাউন্ট সচল</option><option value="other">অন্য কারণ</option></select><button class="btn ghost" data-no="${esc(d.id)}">বাতিল</button><button class="btn danger" data-yes="${esc(d.id)}">রিসেট</button></div><hr></div>` };
      }));
      body.innerHTML = items.length ? items.map((i) => i.html).join("") : emptyState("search", "কোনো অনুরোধ নেই");

      body.onclick = (ev) => {
        const button = ev.target.closest("button");
        if (!button) return;
        if (button.dataset.open) return openUser(button.dataset.open, draw);
        const approve = button.dataset.yes;
        const item = items.find((i) => i.d.id === (approve || button.dataset.no));
        if (!item) return;
        run(button, async () => {
          if (!(await confirmAsk(approve ? "এই ফোন রিসেট করবেন? পুরোনো অ্যাকাউন্টের বাঁধন খুলে যাবে।" : "অনুরোধটি বাতিল করবেন?"))) return;
          const batch = writeBatch(db);
          if (approve) freePhone(batch, approve, item.old ? doc(db, "users", item.oldUid) : null);
          batch.update(item.d.ref, approve ? { status: "approved", resets: item.resets + 1 } : { status: "rejected", rejectReason: body.querySelector(`[data-why="${button.dataset.no}"]`).value });
          await batch.commit();
          toast(approve ? "ফোন রিসেট হয়েছে" : "বাতিল হয়েছে");
          await draw();
        });
      };
    } catch (e) {
      showError(body, e);
    }
  }
  draw();
}

/** Asks first, then blocks or unblocks. A blocked user also leaves the public board. Resolves true when saved. */
export async function setBlocked(uid, blocked) {
  if (!(await confirmAsk(blocked ? "ইউজারকে ব্লক করবেন? সে লগআউট হয়ে যাবে।" : "ইউজারকে আনব্লক করবেন?"))) return false;
  const batch = writeBatch(db);
  batch.update(doc(db, "users", uid), { blocked });
  if (blocked) batch.delete(doc(db, "leaderboard", uid));
  await batch.commit();
  toast("হয়েছে");
  return true;
}

export async function openUser(uid, refresh = () => {}) {
  const ref = doc(db, "users", uid);
  const m = modal("ইউজার", skeleton());

  /** The box stays disabled until the saved note is in it, so a failed read can never be saved over. */
  async function loadNote() {
    const box = $("#note", m.el);
    const save = $("#saveNote", m.el);
    const errorBox = $("#noteErr", m.el);
    try {
      box.value = (await getDoc(noteRef(uid))).data()?.note ?? "";
      box.disabled = save.disabled = false;
    } catch (e) {
      showError(errorBox, e);
    }
    save.onclick = () => run(save, async () => {
      const note = box.value.trim();
      if (note) await setDoc(noteRef(uid), { note, updatedAt: serverTimestamp(), updatedBy: auth.currentUser.uid });
      else await deleteDoc(noteRef(uid));
      toast(note ? "নোট সেভ হয়েছে" : "নোট মুছে গেছে");
      refresh();
    });
  }

  async function draw() {
    const snap = await getDoc(ref);
    if (!snap.exists()) { m.el.innerHTML = emptyState("users", "ইউজার পাওয়া যায়নি"); return; }
    const u = snap.data();
    const rows = [
      ["নাম", u.name], ["ইমেইল", u.email], ["অবস্থা", u.blocked ? "ব্লকড" : "সক্রিয়"], ["পয়েন্ট", num(u.points)], ["মোট আয়", num(u.totalEarned)],
      ["রেফার কোড", u.referralCode], ["যার রেফারে এসেছে", u.referredBy || "—"],
      ["অপেক্ষমাণ উইথড্র", u.pendingWithdraw || "—"], ["জয়েন", dt(u.createdAt)],
      ["ফোন বাঁধা", u.deviceId ? u.deviceId.slice(0, DEVICE_SHORT) + "…" : "না"],
      ["ঝুঁকির সংকেত", riskNames(u.riskFlags) || "নেই"],
    ];
    m.el.innerHTML = `
      <div class="kv">${rows.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join("")}<span>UID</span><b class="mono" id="uid">${esc(uid)}</b></div>
      <div class="row"><button class="btn ${u.blocked ? "" : "danger"}" id="block">${u.blocked ? "আনব্লক করুন" : "ব্লক করুন"}</button><button class="btn ghost" id="cp">UID কপি</button>${u.deviceId ? '<button class="btn ghost" id="dev">ফোন রিসেট</button>' : ""}<button class="btn danger" id="del">চিরতরে ডিলিট</button></div>
      <h4>অ্যাডমিন নোট</h4>
      <textarea id="note" rows="3" maxlength="${NOTE_MAX}" placeholder="শুধু অ্যাডমিন দেখবে। ফাঁকা করে সেভ করলে নোট মুছে যাবে।" aria-label="অ্যাডমিন নোট" disabled></textarea>
      <div class="row end"><button class="btn" id="saveNote" disabled>সেভ</button></div><div id="noteErr"></div>
      <h4>পয়েন্ট অ্যাডজাস্ট</h4>
      <div class="row"><input id="delta" type="number" step="1" placeholder="+৫০ বা -৫০"><input id="why" placeholder="কারণ (আবশ্যক)"></div>
      <div class="row"><button class="btn" id="adj">অ্যাডজাস্ট করুন</button></div>
      <h4>সর্বশেষ হিস্ট্রি</h4><div id="hist" class="mini">${skeleton(2)}</div>
      <h4>উইথড্র রিকোয়েস্ট</h4><div id="wd" class="mini">${skeleton(2)}</div>`;
    $("#cp", m.el).onclick = () => copy(uid);
    loadNote(); // not awaited: the rest of the page does not wait for it

    $("#dev", m.el)?.addEventListener("click", (ev) => run(ev.target, async () => {
      if (!(await confirmAsk("ফোনের সাথে বাঁধন খুলবেন? ইউজার পরের বার অ্যাপ খুললে নতুন বা এই ফোনের সাথে আবার বাঁধা পড়বে।"))) return;
      const batch = writeBatch(db);
      freePhone(batch, u.deviceId, ref);
      await batch.commit();
      toast("ফোন রিসেট হয়েছে");
      await draw();
    }));

    $("#del", m.el).onclick = (ev) => run(ev.target, async () => {
      const ok = await confirmDialog({
        title: "ইউজার ডিলিট", yes: "চিরতরে ডিলিট", word: "CONFIRM", warning: "এটি আর ফেরানো যাবে না।",
        body: `<p>${esc(u.name || u.email)}-এর পয়েন্ট, হিস্ট্রি, উইথড্র রেকর্ড ও ফোন বাঁধনসহ সব ডেটা মুছে যাবে।</p>`,
      });
      if (!ok) return;
      await deleteUser(uid, u);
      m.close();
      toast("ইউজার ডিলিট হয়েছে");
      refresh();
    });

    $("#block", m.el).onclick = (ev) => run(ev.target, async () => {
      if (!(await setBlocked(uid, !u.blocked))) return;
      await draw();
      refresh();
    });

    $("#adj", m.el).onclick = (ev) => run(ev.target, async () => {
      const delta = Number($("#delta", m.el).value);
      const reason = $("#why", m.el).value.trim();
      if (!Number.isInteger(delta) || delta === 0) return toast("সঠিক সংখ্যা দিন (যেমন 50 বা -50)", true);
      if (reason.length < 3) return toast("কারণ লিখুন", true);
      await runTransaction(db, async (tx) => {
        const fresh = (await tx.get(ref)).data();
        const next = (fresh.points || 0) + delta;
        if (next < 0) throw new Error("পয়েন্ট ০-এর নিচে নামবে — অ্যাডজাস্ট বাতিল");
        tx.update(ref, { points: next });
        tx.set(doc(ref, "point_history", "admin_" + Date.now()), {
          source: "admin_adjust", points: delta, reason, by: auth.currentUser.uid, createdAt: serverTimestamp(),
        });
      });
      toast("পয়েন্ট আপডেট হয়েছে");
      await draw();
      refresh();
    });

    try {
      const h = await getDocs(query(collection(ref, "point_history"), orderBy("createdAt", "desc"), limit(HISTORY_SHOWN)));
      $("#hist", m.el).innerHTML = h.docs.length
        ? h.docs.map((d) => { const x = d.data(); return `<div><b class="${x.points < 0 ? "neg" : "pos"}">${x.points > 0 ? "+" : ""}${num(x.points)}</b> ${esc(SOURCE_NAMES[x.source] || x.source)} ${x.reason ? `· ${esc(x.reason)}` : ""}<br><small>${dt(x.createdAt)}</small></div>`; }).join("")
        : emptyState("info", "কোনো হিস্ট্রি নেই");
      const w = await getDocs(query(collection(ref, "withdraw_requests"), orderBy("createdAt", "desc"), limit(WITHDRAWS_SHOWN)));
      $("#wd", m.el).innerHTML = w.docs.length
        ? w.docs.map((d) => { const x = d.data(); return `<div>${taka(x.taka)} · ${esc(x.method)} · ${esc(x.status)}${x.txnId ? ` · <span class="mono">${esc(x.txnId)}</span>` : ""}<br><small>${dt(x.createdAt)}</small></div>`; }).join("")
        : emptyState("withdraw", "কোনো উইথড্র রিকোয়েস্ট নেই");
    } catch (e) {
      showError($("#hist", m.el), e);
    }
  }
  try { await draw(); } catch (e) { showError(m.el, e); }
}
