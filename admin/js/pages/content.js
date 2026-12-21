import { crudPage } from "../crud.js";
import { dt } from "../ui.js";

const byNewest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
const short = (t, n = 60) => (t && t.length > n ? t.slice(0, n) + "…" : t || "");

export const notices = crudPage({
  col: "notices",
  intro: "হোম স্ক্রিনের ব্যানার। অ্যাপ সর্বোচ্চ ৫টি active ব্যানার দেখায়।",
  defaults: { active: true },
  sort: byNewest,
  title: (d) => d.title || "(শিরোনামহীন)",
  active: (d) => d.active,
  sub: (d) => short(d.body),
  fields: [
    { k: "title", label: "শিরোনাম (বাংলা)", type: "text", required: true },
    { k: "titleEn", label: "Title (English, ঐচ্ছিক)", type: "text" },
    { k: "body", label: "বিবরণ (বাংলা)", type: "textarea" },
    { k: "bodyEn", label: "Body (English, ঐচ্ছিক)", type: "textarea" },
    { k: "imageUrl", label: "ছবির লিংক (https://…, ঐচ্ছিক)", type: "url" },
    { k: "active", label: "চালু (active)", type: "bool" },
  ],
});

export const notifications = crudPage({
  col: "notifications",
  canEdit: "create-only",
  intro: "ইন-অ্যাপ নোটিফিকেশন তালিকায় যোগ হয় (বেল আইকনে আনরিড সংখ্যা দেখায়)। <b>ফোনে পুশ</b> পাঠাতে Firebase Console → Messaging → New campaign → Notifications → topic <code>all</code> ব্যবহার করুন (বিস্তারিত ADMIN_SETUP.md)।",
  sort: byNewest,
  title: (d) => d.title || "(শিরোনামহীন)",
  sub: (d) => `${dt(d.createdAt)} · ${short(d.body)}`,
  fields: [
    { k: "title", label: "শিরোনাম (বাংলা)", type: "text", required: true },
    { k: "titleEn", label: "Title (English, ঐচ্ছিক)", type: "text" },
    { k: "body", label: "বিবরণ (বাংলা)", type: "textarea", required: true },
    { k: "bodyEn", label: "Body (English, ঐচ্ছিক)", type: "textarea" },
  ],
});

export const faqs = crudPage({
  col: "faqs",
  intro: "হেল্প সেন্টারের FAQ। ছোট order সংখ্যা আগে দেখায়।",
  stamp: false,
  defaults: { order: 10 },
  sort: (a, b) => (a.order ?? 0) - (b.order ?? 0),
  title: (d) => `${d.order ?? "?"}. ${d.q || ""}`,
  sub: (d) => short(d.a),
  fields: [
    { k: "q", label: "প্রশ্ন (বাংলা)", type: "text", required: true },
    { k: "qEn", label: "Question (English, ঐচ্ছিক)", type: "text" },
    { k: "a", label: "উত্তর (বাংলা)", type: "textarea", required: true },
    { k: "aEn", label: "Answer (English, ঐচ্ছিক)", type: "textarea" },
    { k: "order", label: "ক্রম (order)", type: "int", required: true },
  ],
});

const CATEGORIES = { gk: "সাধারণ জ্ঞান", puzzle: "পাজল/ধাঁধা" };

export const quiz = crudPage({
  col: "quiz_questions",
  intro: "প্রশ্নব্যাংক। অ্যাপ প্রতি রাউন্ডে active প্রশ্ন থেকে বাছে; না থাকলে অ্যাপের ভেতরের প্রশ্ন ব্যবহার হয়।",
  defaults: { category: "gk", active: true, answer: 1 },
  stamp: true,
  sort: (a, b) => (a.category || "").localeCompare(b.category || "") || byNewest(a, b),
  title: (d) => short(d.q, 70),
  active: (d) => d.active,
  sub: (d) => `${CATEGORIES[d.category] || d.category} · সঠিক: ${d.options?.[d.answer] ?? "?"}`,
  fromDoc: (d) => ({
    category: d.category, q: d.q, active: d.active,
    o1: d.options?.[0] ?? "", o2: d.options?.[1] ?? "", o3: d.options?.[2] ?? "", o4: d.options?.[3] ?? "",
    answer: (d.answer ?? 0) + 1,
  }),
  toDoc: (v) => {
    const options = [v.o1, v.o2, v.o3, v.o4].filter(Boolean);
    if (v.o4 && !v.o3) throw new Error("৪ নম্বর অপশন দিলে ৩ নম্বরও দিন");
    const answer = Number(v.answer) - 1;
    if (answer >= options.length) throw new Error("সঠিক উত্তরের নম্বরে কোনো অপশন নেই");
    return { category: v.category, q: v.q, options, answer, active: v.active };
  },
  fields: [
    { k: "category", label: "ধরন", type: "select", options: Object.entries(CATEGORIES) },
    { k: "q", label: "প্রশ্ন", type: "textarea", required: true },
    { k: "o1", label: "অপশন ১", type: "text", required: true },
    { k: "o2", label: "অপশন ২", type: "text", required: true },
    { k: "o3", label: "অপশন ৩ (ঐচ্ছিক)", type: "text" },
    { k: "o4", label: "অপশন ৪ (ঐচ্ছিক)", type: "text" },
    { k: "answer", label: "সঠিক উত্তর কোন নম্বর", type: "select", options: [[1, "১"], [2, "২"], [3, "৩"], [4, "৪"]] },
    { k: "active", label: "চালু (active)", type: "bool" },
  ],
});
