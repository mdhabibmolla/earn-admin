// Firebase Console -> Project settings -> General -> Your apps -> Add app -> Web (</>)
// Copy the firebaseConfig values here. These values are NOT secret:
// security comes from Firestore Security Rules + the admins/{uid} document.
export const firebaseConfig = {
  apiKey: "AIzaSyDiv6ntgiK-N-vMwomyZJjSTNX0FSBrvgw",
  authDomain: "sotota-income.firebaseapp.com",
  databaseURL: "https://sotota-income-default-rtdb.firebaseio.com",
  projectId: "sotota-income",
  storageBucket: "sotota-income.firebasestorage.app",
  messagingSenderId: "896734476955",
  appId: "1:896734476955:web:63e602750fcabc50a6a43e",
  measurementId: "G-12FVCZ0920"
};

// reCAPTCHA v3 site key (public) for App Check. Leave empty to keep App Check off.
export const appCheckSiteKey = "";
