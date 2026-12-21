import { auth, db, doc, getDocs, updateDoc, where, limit, serverTimestamp } from "../fb.js";
import { $, esc, dt, num, modal, toast, run, showError, skeleton, emptyState, textMatches, fillChips, searchBox, tabsHtml, markTab, onTab } from "../ui.js";
import { supportMessages } from "../queries.js";
import { openUser } from "./users.js";

const TABS = [["open", "নতুন"], ["answered", "উত্তর দেওয়া"]];
const LOAD_LIMIT = 100;
/** Ready-made answers: label is the chip, text goes into the reply box. */
const QUICK_REPLIES = [
  { label: "মেসেজ পেয়েছি", text: "ধন্যবাদ, আপনার মেসেজ পেয়েছি। বিষয়টি দেখে জানাচ্ছি।" },
  { label: "উইথড্র যাচাই চলছে", text: "আপনার উইথড্র রিকোয়েস্টটি যাচাই করা হচ্ছে। একটু অপেক্ষা করুন।" },
  { label: "টাকা পাঠানো হয়েছে", text: "আপনার টাকা পাঠানো হয়েছে। অনুগ্রহ করে আপনার নম্বরটি চেক করুন।" },
  { label: "আরও তথ্য দিন", text: "সমস্যাটি বুঝতে আরও তথ্য দরকার। কবে এবং কী করার সময় সমস্যা হয়েছে, লিখে জানান।" },
  { label: "সমাধান হয়েছে", text: "সমস্যাটি সমাধান করা হয়েছে। অ্যাপটি বন্ধ করে আবার খুলে দেখুন।" },
];

export default async function support(root) {
  root.innerHTML = `${tabsHtml("tabs", TABS)}
    <div class="row">${searchBox("বিষয়, নাম, ইমেইল বা মেসেজের লেখা", "মেসেজ খুঁজুন")}</div>
    <p class="hint" id="limitNote" hidden>সার্চ শুধু লোড-হওয়া ${num(LOAD_LIMIT)}টি মেসেজের মধ্যে চলছে।</p><div id="list"></div>`;
  const list = $("#list", root);
  const search = $("#q", root);
  let status = "open";
  let items = null; // null until the current tab has loaded

  const rowHtml = (d) =>
    `<button class="item" data-id="${esc(d.id)}"><span class="grow"><b>${esc(d.subject || "(বিষয় নেই)")}</b><br><small>${esc(d.name)} · ${esc(d.email)} · ${dt(d.createdAt)}</small></span></button>`;

  /** Applies the search box to the loaded messages and draws the result. */
  function render() {
    if (!items) return;
    const shown = items.filter((d) => textMatches([d.subject, d.name, d.email, d.message], search.value));
    list.innerHTML = shown.length
      ? shown.map(rowHtml).join("")
      : emptyState(items.length ? "search" : "support", items.length ? "কোনো মিল পাওয়া যায়নি" : "কোনো মেসেজ নেই");
  }

  async function load() {
    const wanted = status;
    markTab(root, "tabs", wanted);
    items = null;
    list.innerHTML = skeleton();
    try {
      const snap = await getDocs(supportMessages(where("status", "==", wanted), limit(LOAD_LIMIT)));
      if (wanted !== status) return; // the tab changed meanwhile
      items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      $("#limitNote", root).hidden = items.length < LOAD_LIMIT;
      render();
    } catch (e) {
      if (wanted === status) showError(list, e);
    }
  }

  function open(d) {
    const m = modal(d.subject || "মেসেজ", `<div class="kv"><span>নাম</span><b>${esc(d.name)}</b><span>ইমেইল</span><b>${esc(d.email)}</b><span>সময়</span><b>${dt(d.createdAt)}</b></div>
      <div class="row"><button class="btn ghost small" id="profile">ইউজারের প্রোফাইল দেখুন</button></div>
      <p class="msg">${esc(d.message)}</p>
      <div class="row" id="chips"></div>
      <label class="field"><span>আপনার উত্তর (ইউজার অ্যাপে দেখবে)</span><textarea id="reply" rows="4">${esc(d.reply || "")}</textarea></label>
      <div class="row end"><button class="btn" id="send">${d.status === "answered" ? "উত্তর আপডেট" : "উত্তর পাঠান"}</button></div>`);
    $("#profile", m.el).onclick = () => openUser(d.uid); // opens above this message, which stays as it is
    fillChips($("#chips", m.el), $("#reply", m.el), QUICK_REPLIES);
    $("#send", m.el).onclick = (ev) => run(ev.target, async () => {
      const reply = $("#reply", m.el).value.trim();
      if (reply.length < 2) return toast("উত্তর লিখুন", true);
      await updateDoc(doc(db, "support_messages", d.id), { reply, status: "answered", repliedAt: serverTimestamp(), repliedBy: auth.currentUser.uid });
      m.close();
      toast("উত্তর সেভ হয়েছে");
      load();
    });
  }

  onTab(root, "tabs", (value) => {
    status = value;
    load();
  });
  search.oninput = render;
  list.onclick = (ev) => { const i = ev.target.closest(".item"); if (i) open(items.find((x) => x.id === i.dataset.id)); };
  load();
}
