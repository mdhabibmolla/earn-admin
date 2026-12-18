import { db, collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, limit, serverTimestamp } from "./fb.js";
import { $, esc, modal, toast, run, showError, confirmAsk, skeleton, emptyState } from "./ui.js";
import { icon } from "./icons.js";

const LIST_LIMIT = 200;

/**
 * One generic list + add/edit/delete page.
 * fields: [{k, label, type: text|textarea|int|bool|select|url, options?, required?}]
 * options: {col, intro, sort, title(d), active(d)?, sub(d), canEdit, stamp, toDoc(v), fromDoc(d)}
 */
const statusTag = (on) => `<em class="tag ${on ? "ok" : ""}">${on ? `${icon("check", 12)} চালু` : "বন্ধ"}</em>`;

export function crudPage(options) {
  const { col, fields, intro = "", sort = () => 0, title, active, sub = () => "", canEdit = true, stamp = true, toDoc = (v) => v, fromDoc = (d) => d, defaults = {} } = options;

  return async function page(root) {
    root.innerHTML = `${intro ? `<p class="hint">${intro}</p>` : ""}<div class="row"><button class="btn" id="add">${icon("plus")} নতুন</button></div><div id="list"></div>`;
    const list = $("#list", root);
    let items = [];

    async function load() {
      list.innerHTML = skeleton();
      try {
        const snap = await getDocs(query(collection(db, col), limit(LIST_LIMIT)));
        items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sort);
        list.innerHTML = items.length
          ? items.map((d) => `<button class="item" data-id="${esc(d.id)}"><span class="grow"><b>${esc(title(d))}</b>${active ? statusTag(active(d)) : ""}<br><small>${esc(sub(d))}</small></span></button>`).join("")
          : emptyState("info", "কোনো তথ্য নেই");
      } catch (e) { showError(list, e); }
    }

    function form(existing) {
      const v = existing ? fromDoc(existing) : { ...defaults };
      const html = fields.map((f) => {
        const val = v[f.k] ?? "";
        const label = `<span>${esc(f.label)}${f.required ? " *" : ""}</span>`;
        if (f.type === "bool") return `<label class="check"><input type="checkbox" data-k="${f.k}" ${val === true ? "checked" : ""}> ${label}</label>`;
        if (f.type === "textarea") return `<label class="field">${label}<textarea rows="3" data-k="${f.k}">${esc(val)}</textarea></label>`;
        if (f.type === "select") return `<label class="field">${label}<select data-k="${f.k}">${f.options.map(([o, t]) => `<option value="${esc(o)}" ${String(val) === String(o) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
        return `<label class="field">${label}<input data-k="${f.k}" ${f.type === "int" ? 'type="number" step="1"' : f.type === "url" ? 'type="url"' : ""} value="${esc(val)}"></label>`;
      }).join("");
      const m = modal(existing ? "এডিট" : "নতুন", `${html}<div class="row end">${existing && canEdit !== "create-only" ? '<button class="btn danger" id="del">মুছুন</button>' : ""}${existing && canEdit === "create-only" ? "" : '<button class="btn" id="ok">সেভ</button>'}</div>`);

      if (existing && canEdit === "create-only") m.el.querySelectorAll("[data-k]").forEach((el) => (el.disabled = true));
      $("#ok", m.el)?.addEventListener("click", (ev) => run(ev.target, async () => {
        const values = {};
        for (const f of fields) {
          const el = m.el.querySelector(`[data-k="${f.k}"]`);
          let x = f.type === "bool" ? el.checked : el.value.trim();
          if (f.type === "int") x = x === "" ? null : Number(x);
          if (f.required && (x === "" || x === null || Number.isNaN(x))) return toast(`"${f.label}" আবশ্যক`, true);
          if (f.type === "int" && x !== null && !Number.isInteger(x)) return toast(`"${f.label}" পূর্ণসংখ্যা হতে হবে`, true);
          values[f.k] = x;
        }
        let data;
        try { data = toDoc(values); } catch (e) { return toast(e.message, true); }
        if (existing) await updateDoc(doc(db, col, existing.id), data);
        else await addDoc(collection(db, col), stamp ? { ...data, createdAt: serverTimestamp() } : data);
        m.close();
        toast("সেভ হয়েছে");
        load();
      }));

      $("#del", m.el)?.addEventListener("click", async (ev) => {
        if (!(await confirmAsk("সত্যিই মুছে ফেলবেন?", "মুছুন"))) return;
        await run(ev.target, async () => {
          await deleteDoc(doc(db, col, existing.id));
          m.close();
          toast("মুছে গেছে");
          load();
        });
      });
    }

    $("#add", root).onclick = () => form(null);
    list.onclick = (ev) => {
      const item = ev.target.closest(".item");
      if (item) form(items.find((x) => x.id === item.dataset.id));
    };
    load();
  };
}
