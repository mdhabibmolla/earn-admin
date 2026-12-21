// Web version of the in-app "Delete account" (same steps as lib/core/services/account_service.dart).
// Needs admin/js/firebase-config.js to be filled in and this site's domain in
// Firebase Authentication -> Settings -> Authorized domains.
import {
  auth, db, onAuthStateChanged, signOut, signInWithPopup, GoogleAuthProvider,
  signInWithEmailAndPassword, reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider,
  deleteUser, doc, getDoc, updateDoc, deleteDoc, getDocs, collection, query, where, limit, serverTimestamp,
} from "../js/fb.js";

const $ = (id) => document.getElementById(id);
const T = {
  needSignIn: "লগইন ব্যর্থ। ইমেইল/পাসওয়ার্ড ঠিক আছে কি? / Sign-in failed. Check your email and password.",
  pending: "টাকা তোলার একটি আবেদন অপেক্ষায় আছে। সিদ্ধান্ত হওয়ার পর আবার চেষ্টা করুন। / A withdrawal request is pending. Try again after it is decided.",
  done: "অ্যাকাউন্ট মুছে ফেলা হয়েছে। / Your account has been deleted.",
  failed: "মোছা শেষ হয়নি। আবার চেষ্টা করুন; না হলে ইমেইল করুন। / Deletion did not finish. Try again, or email us.",
  noUser: "এই অ্যাকাউন্টের তথ্য পাওয়া যায়নি। / No data found for this account.",
};

function say(text, isError = false) {
  const box = $("msg");
  box.textContent = text;
  box.className = "msg" + (isError ? " err" : "");
  box.hidden = !text;
}

function show(user) {
  $("loginBox").hidden = !!user;
  $("deleteBox").hidden = !user;
  $("who").textContent = user ? (user.email || user.displayName || user.uid) : "";
}

onAuthStateChanged(auth, show);

$("google").onclick = async () => {
  say("");
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch { say(T.needSignIn, true); }
};
$("emailForm").onsubmit = async (e) => {
  e.preventDefault();
  say("");
  try { await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value); }
  catch { say(T.needSignIn, true); }
};
$("sure").onchange = () => { $("delete").disabled = !$("sure").checked; };
$("cancel").onclick = () => signOut(auth);

async function reconfirm(user) {
  // Firebase wants a fresh login before it deletes a login account.
  const usesPassword = user.providerData.some((p) => p.providerId === "password");
  if (usesPassword) {
    const password = $("password").value || prompt("Password / পাসওয়ার্ড");
    if (!password) throw new Error("cancelled");
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } else {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  }
}

async function deleteAll(col) {
  for (;;) {
    const page = await getDocs(query(col, limit(100)));
    if (page.empty) return;
    await Promise.all(page.docs.map((d) => deleteDoc(d.ref)));
  }
}

async function deleteIfExists(ref) {
  if ((await getDoc(ref)).exists()) await deleteDoc(ref);
}

$("delete").onclick = async () => {
  const user = auth.currentUser;
  if (!user) return;
  $("delete").disabled = true;
  say("…");
  try {
    await reconfirm(user);
    const userRef = doc(db, "users", user.uid);
    const data = (await getDoc(userRef)).data();
    if (data) {
      if (data.pendingWithdraw) { say(T.pending, true); $("delete").disabled = false; return; }
      if (!data.deleteRequestedAt) await updateDoc(userRef, { deleteRequestedAt: serverTimestamp() });
      await deleteAll(collection(userRef, "point_history"));
      await deleteAll(query(collection(db, "support_messages"), where("uid", "==", user.uid)));
      await deleteAll(query(collection(db, "referrals"), where("referee", "==", user.uid)));
      await deleteIfExists(doc(db, "referral_codes", data.referralCode || "-"));
      await deleteIfExists(doc(db, "leaderboard", user.uid));
      await deleteDoc(userRef);
    }
    await deleteUser(user);
    show(null);
    $("loginBox").hidden = true;
    say(T.done);
  } catch (err) {
    console.error(err);
    say(T.failed, true);
    $("delete").disabled = !$("sure").checked;
  }
};
