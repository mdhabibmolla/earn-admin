// Small helpers shared by all pages. Everything user-written goes through esc().
import { icon } from "./icons.js";

export const $ = (selector, root = document) => root.querySelector(selector);

export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const num = (n) => Number(n || 0).toLocaleString("en-US");

export const taka = (n) => `৳${num(n)}`;

export const dt = (ts) => {
  const d = ts?.toDate?.();
  return d ? d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
};

export const DAY_MS = 86400000;
const BD_OFFSET_MS = 21600000; // Bangladesh is UTC+6

/** Day number in Bangladesh time, same as AppDay.today() and firestore.rules. */
export const dayNumber = () => Math.floor((Date.now() + BD_OFFSET_MS) / DAY_MS);

/** Milliseconds (UTC epoch) of Bangladesh midnight at the start of day number [n]. */
export const dayStartMs = (n) => n * DAY_MS - BD_OFFSET_MS;

const TOAST_MS = 3500;

export function toast(message, bad = false) {
  const el = document.createElement("div");
  el.className = "toast" + (bad ? " bad" : "");
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), TOAST_MS);
}

/** Readable error, with the "create index" link Firestore puts in the message. */
export function errorHtml(e) {
  const msg = String(e?.message || e);
  const link = msg.match(/https:\/\/console\.firebase\.google\.com\S+/);
  if (e?.code === "permission-denied") {
    return "অনুমতি নেই (permission-denied)। firestore.rules পাবলিশ করেছেন এবং admins/{uid} ডকুমেন্ট বানিয়েছেন কিনা দেখুন।";
  }
  if (link) {
    return `Firestore-এ একটি index দরকার। <a href="${esc(link[0])}" target="_blank" rel="noopener">এখানে ট্যাপ করে index বানান</a>, ২-৩ মিনিট পর পেজ রিফ্রেশ করুন।`;
  }
  return esc(msg);
}

export function showError(el, e) {
  el.innerHTML = `<div class="err">${errorHtml(e)}</div>`;
}

/** Grey pulsing blocks shown while a list loads. */
export const skeleton = (lines = 3) =>
  `<div class="skeleton" role="status" aria-label="লোড হচ্ছে">${"<span></span>".repeat(lines)}</div>`;

/** Icon + message for "nothing here" states. */
export const emptyState = (iconName, text) => `<div class="empty">${icon(iconName, 32)}<p>${esc(text)}</p></div>`;

/** Search field with a leading icon. Its input has id="q". */
export const searchBox = (placeholder, label) =>
  `<label class="search">${icon("search")}<input type="search" id="q" placeholder="${esc(placeholder)}" aria-label="${esc(label)}" autocomplete="off"></label>`;

/** A row of tab buttons; [pairs] is [[value, label], ...]. Use with markTab() and onTab(), same [id]. */
export const tabsHtml = (id, pairs) =>
  `<div class="tabs" id="${id}">${pairs.map(([value, label]) => `<button data-tab="${esc(value)}">${esc(label)}</button>`).join("")}</div>`;

/** Highlights the tab with [value] in the tab row [id]. */
export const markTab = (root, id, value) =>
  $(`#${id}`, root).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === value));

/** Calls [fn](value) when a tab of the row [id] is tapped. */
export function onTab(root, id, fn) {
  $(`#${id}`, root).onclick = (ev) => {
    const tab = ev.target.closest("[data-tab]");
    if (tab) fn(tab.dataset.tab);
  };
}

/** True when [term] appears in any of [values] (case-insensitive). An empty term matches everything. */
export function textMatches(values, term) {
  const needle = term.trim().toLowerCase();
  return !needle || values.some((v) => String(v ?? "").toLowerCase().includes(needle));
}

/** Draws one chip per { label, text } in [box]; tapping a chip puts its text in [textarea], ready to edit. */
export function fillChips(box, textarea, choices) {
  box.innerHTML = choices.map((c, i) => `<button type="button" class="btn ghost small" data-chip="${i}">${esc(c.label)}</button>`).join("");
  box.onclick = (ev) => {
    const chip = ev.target.closest("[data-chip]");
    if (!chip) return;
    textarea.value = choices[chip.dataset.chip].text;
    textarea.focus();
  };
}

export function modal(title, bodyHtml) {
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap";
  wrap.innerHTML = `<div class="modal"><div class="modal-head"><b>${esc(title)}</b><button class="icon-btn" aria-label="বন্ধ করুন">${icon("close")}</button></div><div class="modal-body">${bodyHtml}</div></div>`;
  const close = () => wrap.remove();
  wrap.addEventListener("click", (ev) => ev.target === wrap && close());
  $(".modal-head .icon-btn", wrap).onclick = close;
  document.body.append(wrap);
  return { el: $(".modal-body", wrap), close };
}

/**
 * Yes/no dialog; resolves true or false. [body] is ready HTML, so escape anything dynamic in it.
 * With [word], the yes button stays off until that word is typed; [warning] opens its line.
 */
export function confirmDialog({ title = "নিশ্চিত করুন", body, yes = "হ্যাঁ", no = "না", word = "", warning = "" }) {
  return new Promise((resolve) => {
    const guard = word
      ? `<label class="field"><span>${icon("alert", 16)} ${esc(warning)} নিশ্চিত করতে <b>${esc(word)}</b> লিখুন</span><input id="word" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>`
      : "";
    const m = modal(title, `${body}${guard}<div class="row end"><button class="btn ghost" id="no">${esc(no)}</button><button class="btn" id="yes"${word ? " disabled" : ""}>${esc(yes)}</button></div>`);
    if (word) $("#word", m.el).oninput = (ev) => ($("#yes", m.el).disabled = ev.target.value.trim() !== word);
    $("#no", m.el).onclick = () => (m.close(), resolve(false));
    $("#yes", m.el).onclick = () => (m.close(), resolve(true));
  });
}

export const confirmAsk = (text, yes) => confirmDialog({ body: `<p>${esc(text)}</p>`, yes });

/** Runs [fn] with the button disabled and a spinner inside; shows errors as a toast. */
export async function run(button, fn) {
  const spinner = document.createElement("span");
  spinner.className = "spinner";
  spinner.setAttribute("aria-hidden", "true");
  if (button) {
    button.disabled = true;
    button.prepend(spinner);
  }
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(e?.code === "permission-denied" ? "অনুমতি নেই (rules দেখুন)" : String(e?.message || e), true);
  } finally {
    if (button) button.disabled = false;
    spinner.remove();
  }
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("কপি হয়েছে");
  } catch {
    toast(text);
  }
}
