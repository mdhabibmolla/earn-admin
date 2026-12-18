// Watches for new work while the admin is signed in: tab title, menu badges and an optional beep.
// Two Firestore listeners (no timer): they report only when something changes, which keeps reads low on the free plan.
// When a count changes it sends the "admin:tick" event so other pages (the dashboard) can refresh.
import { num } from "./ui.js";
import { icon } from "./icons.js";
import { onSnapshot, where, limit } from "./fb.js";
import { withdrawRequests, supportMessages } from "./queries.js";

const WATCH_LIMIT = 50; // each list is watched up to this many items; the badge then shows "50+"
const SOUND_KEY = "alertSound";
const BEEP_HZ = 880;
const BEEP_SECONDS = 0.15;
const BEEP_VOLUME = 0.15;
const BASE_TITLE = document.title;

/** Menu pages that get a badge; the key is also the key of the count in counts. */
export const ALERT_PAGES = ["withdraw", "support"];

const counts = { withdraw: 0, support: 0 };
const seen = { withdraw: false, support: false }; // true once a list has delivered its first answer
let stops = []; // functions that detach the two listeners
let audio = null;

const soundOn = () => {
  try { return localStorage.getItem(SOUND_KEY) === "on"; } catch { return false; }
};

function saveSound(on) {
  try { localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch { /* storage blocked: the choice lasts until reload */ }
}

/** Must run inside a click or tap, because browsers only start audio after the user did something. */
function unlockAudio() {
  audio ??= new AudioContext();
  audio.resume();
}

function beep() {
  if (!soundOn() || audio?.state !== "running") return;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = BEEP_HZ;
  volume.gain.value = BEEP_VOLUME;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + BEEP_SECONDS);
}

/** Header bell: shows the sound state and flips it on tap. */
export function bindSoundButton(button) {
  const show = () => {
    const on = soundOn();
    button.innerHTML = icon(on ? "bell" : "bellOff");
    button.setAttribute("aria-label", `নতুন রিকোয়েস্টের শব্দ: ${on ? "চালু" : "বন্ধ"} (বদলাতে ট্যাপ করুন)`);
  };
  button.onclick = () => {
    const on = !soundOn();
    saveSound(on);
    if (on) unlockAudio();
    show();
  };
  // A saved "on" survives a reload, but the browser still wants one tap before it plays sound.
  document.addEventListener("pointerdown", () => soundOn() && unlockAudio(), { once: true });
  show();
}

function showCounts(current) {
  const total = Object.values(current).reduce((sum, n) => sum + n, 0);
  document.title = total ? `(${num(total)}) ${BASE_TITLE}` : BASE_TITLE;
  document.querySelectorAll("[data-badge]").forEach((badge) => {
    const n = current[badge.dataset.badge] || 0;
    badge.textContent = num(n) + (n >= WATCH_LIMIT ? "+" : "");
    badge.hidden = !n;
  });
}

/** Listens to one list. Beeps and sends "admin:tick" only for changes after the first answer. */
function watch(page, q) {
  return onSnapshot(q, (snap) => {
    const old = counts[page];
    const n = snap.size;
    counts[page] = n;
    showCounts(counts);
    if (seen[page] && n > old) beep();
    if (seen[page] && n !== old) document.dispatchEvent(new Event("admin:tick"));
    seen[page] = true;
  }, (e) => console.error(e));
}

export function startAlerts() {
  stopAlerts(); // never keep two sets of listeners
  stops = [
    watch("withdraw", withdrawRequests(where("status", "==", "pending"), limit(WATCH_LIMIT))),
    watch("support", supportMessages(where("status", "==", "open"), limit(WATCH_LIMIT))),
  ];
}

export function stopAlerts() {
  stops.forEach((stop) => stop());
  stops = [];
  counts.withdraw = counts.support = 0;
  seen.withdraw = seen.support = false;
  showCounts({});
}
