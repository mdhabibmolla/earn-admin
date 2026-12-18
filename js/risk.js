// The risk flags the app reports (DeviceService.risks in lib/, limited to these by firestore.rules).
// Bangla name and one-line meaning of each; used by the suspicious list and the user page.
export const RISK_FLAGS = {
  emulator: { name: "ইমুলেটর", about: "আসল ফোন নয়, কম্পিউটারে চালানো নকল ফোন বলে মনে হচ্ছে।" },
  root: { name: "রুট করা ফোন", about: "ফোনে রুট বা অনানুষ্ঠানিক সিস্টেমের চিহ্ন আছে, এতে কারসাজি করা সহজ।" },
  vpn: { name: "VPN", about: "যাচাইয়ের সময় VPN চালু ছিল, আসল অবস্থান লুকানো থাকতে পারে।" },
};

/** The flags as one plain-text line; a key that is not in the map stays as it is. */
export const riskNames = (flags) =>
  (flags || []).map((key) => (Object.hasOwn(RISK_FLAGS, key) ? RISK_FLAGS[key].name : key)).join(", ");
