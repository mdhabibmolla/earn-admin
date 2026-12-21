import {
  auth, db, doc, getDoc, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup,
  GoogleAuthProvider, signOut, sendPasswordResetEmail,
} from "./fb.js";
import { $, esc, toast, copy, errorHtml, showError } from "./ui.js";
import { icon } from "./icons.js";
import { startAlerts, stopAlerts, bindSoundButton, ALERT_PAGES } from "./alerts.js";
import dashboard from "./pages/dashboard.js";
import users from "./pages/users.js";
import withdraw from "./pages/withdraw.js";
import config from "./pages/config.js";
import support from "./pages/support.js";
import suspicious from "./pages/suspicious.js";
import { notices, notifications, faqs, quiz } from "./pages/content.js";

const PAGES = {
  dashboard: ["dashboard", "ড্যাশবোর্ড", dashboard, "আয়-ব্যয়"],
  users: ["users", "ইউজার", users, "আয়-ব্যয়"],
  withdraw: ["withdraw", "উইথড্র", withdraw, "আয়-ব্যয়"],
  config: ["config", "কনফিগ", config, "নিয়ন্ত্রণ"],
  notices: ["notice", "নোটিশ/ব্যানার", notices, "কনটেন্ট"],
  notifications: ["bell", "নোটিফিকেশন", notifications, "কনটেন্ট"],
  quiz: ["quiz", "কুইজ প্রশ্ন", quiz, "কনটেন্ট"],
  faqs: ["faq", "FAQ", faqs, "কনটেন্ট"],
  support: ["support", "সাপোর্ট", support, "নিয়ন্ত্রণ"],
  suspicious: ["alert", "সন্দেহজনক", suspicious, "নিয়ন্ত্রণ"],
};

const screens = { login: $("#login"), denied: $("#denied"), shell: $("#shell"), boot: $("#boot") };
const show = (name) => Object.entries(screens).forEach(([k, el]) => (el.hidden = k !== name));
let renderToken = 0;

async function route() {
  const hash = location.hash.slice(1);
  const name = Object.hasOwn(PAGES, hash) ? hash : "dashboard";
  const [iconName, title, page] = PAGES[name];
  $("#title").innerHTML = `${icon(iconName)} ${esc(title)}`;
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.p === name));
  const main = $("#main");
  const token = ++renderToken;
  main.innerHTML = "";
  const holder = document.createElement("div");
  main.append(holder);
  try {
    await page(holder);
  } catch (e) {
    if (token === renderToken) showError(holder, e);
  }
  window.scrollTo(0, 0);
}

const THEMES = { system: ["system", "সিস্টেম"], light: ["sun", "লাইট"], dark: ["moon", "ডার্ক"] };
function showTheme() {
  const [iconName, label] = THEMES[document.documentElement.dataset.pref];
  $("#theme").innerHTML = icon(iconName);
  $("#theme").setAttribute("aria-label", `থিম: ${label} (বদলাতে ট্যাপ করুন)`);
}
$("#theme").onclick = () => (cycleTheme(), showTheme());
showTheme();
bindSoundButton($("#sound"));

const NAV_GROUPS = [...new Set(Object.values(PAGES).map((p) => p[3]))];
const navLink = ([k, [i, t]]) => `<a href="#${k}" data-p="${k}">${icon(i)} ${esc(t)}${ALERT_PAGES.includes(k) ? `<em class="badge bad" data-badge="${k}" hidden></em>` : ""}</a>`;
$("#nav").innerHTML = NAV_GROUPS.map((group) => {
  const links = Object.entries(PAGES).filter(([, p]) => p[3] === group).map(navLink).join("");
  return `<p class="nav-title">${esc(group)}</p>${links}`;
}).join("");
document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));

// Mobile drawer: one state (body.nav-open) drives the panel, the scrim and the scroll lock.
function setNav(open) {
  document.body.classList.toggle("nav-open", open);
  $("#menu").setAttribute("aria-expanded", String(open));
}
$("#menu").onclick = () => setNav(!document.body.classList.contains("nav-open"));
$("#scrim").onclick = () => setNav(false);
$("#nav").onclick = (ev) => ev.target.closest("a") && setNav(false);
document.addEventListener("keydown", (ev) => ev.key === "Escape" && setNav(false));
window.addEventListener("hashchange", () => auth.currentUser && !screens.shell.hidden && route());

const loginMsg = (html) => ($("#loginErr").innerHTML = html ? `<div class="err">${html}</div>` : "");
const loginError = (e) => loginMsg(e.code === "auth/popup-closed-by-user" ? "" : e.code?.startsWith("auth/") ? esc(e.code) : errorHtml(e));

$("#google").onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(loginError);
$("#emailForm").onsubmit = (ev) => {
  ev.preventDefault();
  loginMsg("");
  signInWithEmailAndPassword(auth, $("#email").value.trim(), $("#password").value).catch(loginError);
};
$("#forgot").onclick = () => {
  const email = $("#email").value.trim();
  if (!email) return loginMsg("আগে ইমেইল লিখুন");
  sendPasswordResetEmail(auth, email).then(() => toast("রিসেট লিংক পাঠানো হয়েছে")).catch(loginError);
};
document.querySelectorAll(".logout").forEach((b) => (b.onclick = () => signOut(auth)));

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    stopAlerts();
    return show("login");
  }
  show("boot");
  try {
    // The same check exists in firestore.rules (isAdmin), so this is only for a friendly screen.
    const admin = await getDoc(doc(db, "admins", user.uid));
    if (!admin.exists()) {
      $("#myUid").textContent = user.uid;
      $("#copyUid").onclick = () => copy(user.uid);
      return show("denied");
    }
  } catch (e) {
    $("#myUid").textContent = user.uid;
    $("#copyUid").onclick = () => copy(user.uid);
    return show("denied");
  }
  show("shell");
  startAlerts();
  route();
});
