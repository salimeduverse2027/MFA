// Upgrade features: logo, timetable, fees, exports, notifications, backup.
// Everything here only ADDS to the existing app and database; nothing is removed.
let C; // shared context from app.js
export const init = (ctx) => (C = ctx);

// ---------- organisation name / address in the selected language ----------
export const orgName = () => { const c = C.data.config || {}; return (C.lang() === "bn" ? c.nameBn || c.nameEn : c.nameEn || c.nameBn) || c.name || ""; };
export const orgAddress = () => { const c = C.data.config || {}; return (C.lang() === "bn" ? c.addressBn || c.addressEn : c.addressEn || c.addressBn) || c.address || ""; };
export const logoSrc = () => { const l = C.data.config?.logo; return typeof l === "string" && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(l) ? l : ""; };
export function logoImg(cls = "logo") { const s = logoSrc(); return s ? C.h("img", { src: s, alt: "", className: cls }) : null; }
export const letterhead = () => C.h("div", { className: "letterhead" }, logoImg("logo big"), C.h("div", {}, C.h("h2", {}, orgName()), C.h("p", {}, orgAddress())));
export const pickLang = (bn, en) => (C.lang() === "bn" ? bn || en : en || bn) || "";

export function logoForm() {
  const { h, T, toast, write, btn } = C;
  const input = h("input", { type: "file", accept: "image/png,image/jpeg", hidden: true, onchange: async () => {
    const f = input.files[0]; input.value = ""; if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) return toast(T("Choose a PNG or JPG picture.", "PNG বা JPG ছবি বেছে নিন।"), true);
    if (f.size > 8e6) return toast(T("The picture is too large (max 8 MB).", "ছবি অনেক বড় (সর্বোচ্চ ৮ এমবি)।"), true);
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 300 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL(f.type === "image/png" ? "image/png" : "image/jpeg", 0.9);
      if (url.length > 400000) return toast(T("The picture is too detailed. Try a simpler logo.", "ছবিটি অনেক ভারী। সহজ লোগো দিন।"), true);
      write(C.store().set("config/madrasah", { logo: url }), T("Logo saved", "লোগো সংরক্ষিত"));
    } catch (e) { toast(T("Could not read that picture.", "ছবিটি পড়া যায়নি।"), true); }
  } });
  return C.card(h("h2", {}, T("Logo", "লোগো")), logoImg("logo big"), h("p", { className: "muted" }, T("PNG or JPG. It is resized to fit.", "PNG বা JPG। আকার নিজে থেকে ছোট করা হবে।")),
    h("div", { className: "row" }, btn(logoSrc() ? T("Replace logo", "লোগো বদলান") : T("Upload logo", "লোগো আপলোড"), () => input.click(), "primary"),
      logoSrc() && btn(T("Remove logo", "লোগো সরান"), (e) => { if (!e.target.dataset.armed) { e.target.dataset.armed = "1"; e.target.textContent = T("Tap again", "আবার চাপুন"); return; } write(C.store().set("config/madrasah", { logo: C.DEL })); })), input);
}

// ---------- xlsx writer (no library) ----------
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), c = crc(d);
    const lh = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, 0, 2], [12, 0x21, 2], [14, c, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2], [28, 0, 2]]
      .forEach(([o, v, w]) => (w === 4 ? lh.setUint32(o, v, true) : lh.setUint16(o, v, true)));
    parts.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, 0, 2], [14, 0x21, 2], [16, c, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2], [42, off, 4]]
      .forEach(([o, v, w]) => (w === 4 ? ch.setUint32(o, v, true) : ch.setUint16(o, v, true)));
    cen.push(new Uint8Array(ch.buffer), n); off += 30 + n.length + d.length;
  }
  const cs = cen.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(end.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const col = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
export function xlsxBlob(sheetName, rows) {
  const sheet = rows.map((r, y) => `<row r="${y + 1}">` + r.map((v, x) => v === "" || v == null ? "" : typeof v === "number" && Number.isFinite(v)
    ? `<c r="${col(x)}${y + 1}"><v>${v}</v></c>` : `<c r="${col(x)}${y + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join("") + "</row>").join("");
  const x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ["[Content_Types].xml", x + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ["_rels/.rels", x + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", x + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1")}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", x + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/worksheets/sheet1.xml", x + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`],
  ]);
}
export function download(blob, name) {
  const a = C.h("a", { href: URL.createObjectURL(blob), download: name.replace(/[^\p{L}\p{N}._ -]/gu, "_") });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const printBar = (back, extra) => C.h("div", { className: "row noprint" }, C.btn(C.T("Back", "ফিরে যান"), back), C.btn(C.T("Print / save PDF", "প্রিন্ট / PDF"), () => window.print(), "primary"), extra);

// ---------- student list export ----------
export function studentExportView() {
  const { h, T, num, card, empty, table, ui, render, data } = C;
  const all = C.need("students", {});
  const back = () => { ui.report = null; render(); };
  if (all == null) return card(empty(T("Loading…", "লোড হচ্ছে…")));
  const cls = C.classes();
  const f = (ui.exp ||= { classId: "", section: "" });
  const sections = [...new Set(all.filter((s) => !f.classId || s.classId === f.classId).map((s) => s.section).filter(Boolean))].sort();
  if (f.section && !sections.includes(f.section)) f.section = "";
  const name = (id) => cls.find((c) => c.id === id)?.name || "";
  const list = all.filter((s) => (!f.classId || s.classId === f.classId) && (!f.section || s.section === f.section))
    .sort((a, b) => name(a.classId).localeCompare(name(b.classId), undefined, { numeric: true }) || String(a.section || "").localeCompare(String(b.section || "")) || a.roll - b.roll);
  const head = [T("Student ID", "শিক্ষার্থী আইডি"), T("Name", "নাম"), T("Father's name", "পিতার নাম"), T("Class", "শ্রেণি"), T("Section", "শাখা"), T("Roll", "রোল"), T("Contact", "যোগাযোগ"), T("Address", "ঠিকানা"), T("Admission date", "ভর্তির তারিখ")];
  const rows = list.map((s) => [s.studentId || "", s.name, s.fatherName || s.guardian || "", name(s.classId), s.section || "", s.roll, s.phone || "", s.address || "", s.admissionDate || ""]);
  return [printBar(back, C.btn(T("Download Excel", "Excel ডাউনলোড"), () => download(xlsxBlob(T("Students", "শিক্ষার্থী"), [head, ...rows]), `students-${C.lang()}.xlsx`))),
    h("section", { className: "card noprint" }, h("div", { className: "grid2" },
      C.picker("expClass", T("Class", "শ্রেণি"), f.classId, [["", T("All classes", "সব শ্রেণি")], ...cls.map((c) => [c.id, c.name])], (v) => (f.classId = v)),
      C.picker("expSec", T("Section", "শাখা"), f.section, [["", T("All sections", "সব শাখা")], ...sections.map((s) => [s, s])], (v) => (f.section = v)))),
    h("section", { className: "card sheet" }, letterhead(), h("h3", {}, `${T("Student list", "শিক্ষার্থীর তালিকা")} (${num(list.length)})`),
      table(head, rows.map((r) => r.map((v, i) => (i === 5 ? num(v) : v)))))];
}

// ---------- timetable ----------
const DAYS = [["sat", "Saturday", "শনিবার"], ["sun", "Sunday", "রবিবার"], ["mon", "Monday", "সোমবার"], ["tue", "Tuesday", "মঙ্গলবার"], ["wed", "Wednesday", "বুধবার"], ["thu", "Thursday", "বৃহস্পতিবার"]];
const okTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const tmin = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
const clock = (t) => { if (!okTime(t || "")) return ""; const m = tmin(t); return C.num(`${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")}`); };
const slug = (s) => String(s || "-").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 12) || "-";

export function routineView() {
  const { h, T, num, card, empty, btn, ui, render, data, isAdmin } = C;
  const periods = C.need("periods", {});
  const mode = (ui.rmode ||= "class");
  const seg = h("div", { className: "seg" }, [["class", T("By class", "শ্রেণি অনুযায়ী")], ["teacher", T("By teacher", "শিক্ষক অনুযায়ী")], ["day", T("By day", "দিন অনুযায়ী")]]
    .map(([id, t]) => h("button", { type: "button", "aria-pressed": String(mode === id), onclick: () => { ui.rmode = id; render(); } }, t)));
  if (periods == null) return [seg, card(empty(T("Loading…", "লোড হচ্ছে…")))];
  const cls = C.classes(), cname = (id) => cls.find((c) => c.id === id)?.name || "?";
  const sorted = (l) => [...l].sort((a, b) => a.no - b.no || tmin(a.start || "00:00") - tmin(b.start || "00:00"));
  const cellText = (p, showClass) => h("div", { className: "pcell" }, h("strong", {}, p.subject || T("(empty)", "(খালি)")), h("span", {}, showClass ? `${cname(p.classId)}${p.section ? " " + p.section : ""}` : C.userName(p.teacher)),
    h("small", {}, `${clock(p.start)}${p.end ? " – " + clock(p.end) : ""}`));
  const open = (p) => (isAdmin ? periodForm(p) : null);
  let body;
  if (mode === "class") {
    const c = C.pick(cls, "classId"); if (!c) return [seg, C.noClasses()];
    const mine = periods.filter((p) => p.classId === c.id);
    const secs = [...new Set(mine.map((p) => p.section || ""))].sort();
    if (ui.rsec == null || (ui.rsec && !secs.includes(ui.rsec))) ui.rsec = "";
    const show = mine.filter((p) => !ui.rsec || (p.section || "") === ui.rsec);
    body = [card(h("div", { className: "grid2" }, C.classPicker(), C.picker("secPick", T("Section", "শাখা"), ui.rsec, [["", T("All", "সব")], ...secs.filter(Boolean).map((s) => [s, s])], (v) => (ui.rsec = v))),
      isAdmin && h("div", { className: "row" }, btn(T("Add period", "পিরিয়ড যোগ করুন"), () => periodForm(null, c.id), "primary"), btn(T("Set periods per day", "দিনে পিরিয়ড সংখ্যা"), () => countForm(c.id)))),
      card(grid(show, (p) => cellText(p, false), open))];
  } else if (mode === "teacher") {
    const t = C.teachers(); if (!t.some((u) => u.id === ui.rteacher)) ui.rteacher = t.some((u) => u.id === C.me().uid) ? C.me().uid : t[0]?.id || "";
    body = [card(C.picker("tPick", T("Teacher", "শিক্ষক"), ui.rteacher, t.map((u) => [u.id, u.name]), (v) => (ui.rteacher = v))), card(grid(periods.filter((p) => p.teacher === ui.rteacher), (p) => cellText(p, true), open))];
  } else {
    if (!DAYS.some(([d]) => d === ui.rday)) ui.rday = "sat";
    const day = periods.filter((p) => p.day === ui.rday);
    body = [card(C.picker("dayPick", T("Day", "দিন"), ui.rday, DAYS.map(([d, en, bn]) => [d, T(en, bn)]), (v) => (ui.rday = v))),
      card(day.length ? sorted(day).sort((a, b) => tmin(a.start || "00:00") - tmin(b.start || "00:00") || a.no - b.no).map((p) => h("div", { className: "item" }, h("strong", {}, `${clock(p.start)} – ${clock(p.end)}  ${p.subject || ""}`),
        h("span", { className: "muted" }, `${cname(p.classId)}${p.section ? " " + p.section : ""} · ${C.userName(p.teacher)} · ${T("Period", "পিরিয়ড")} ${num(p.no)}`), isAdmin && btn(T("Edit", "সম্পাদনা"), () => periodForm(p), "link"))) : empty(T("No periods on this day.", "এই দিনে কোনো পিরিয়ড নেই।")))];
  }
  return [seg, body, isAdmin && empty(T("Tap a period to edit it.", "সম্পাদনা করতে পিরিয়ডে চাপুন।"))];
  function grid(list, render1, onOpen) {
    if (!list.length) return empty(T("No periods yet.", "এখনো কোনো পিরিয়ড নেই।"));
    const max = Math.max(...list.map((p) => p.no));
    const rows = []; for (let n = 1; n <= max; n++) rows.push(n);
    return h("div", { className: "scroll" }, h("table", { className: "tt" }, h("thead", {}, h("tr", {}, h("th", {}, "#"), DAYS.map(([, en, bn]) => h("th", {}, T(en, bn))))),
      h("tbody", {}, rows.map((n) => h("tr", {}, h("th", {}, num(n)), DAYS.map(([d]) => {
        const here = sorted(list.filter((p) => p.day === d && p.no === n));
        return h("td", {}, here.map((p) => { const b = h("button", { type: "button", className: "pbtn", onclick: () => onOpen(p) }, render1(p)); b.disabled = !isAdmin; return b; }));
      }))))));
  }
}
function conflicts(p, all) {
  const T = C.T, s = tmin(p.start), e = tmin(p.end);
  for (const o of all) {
    if (o.id === p.id || o.day !== p.day || !okTime(o.start || "") || !okTime(o.end || "")) continue;
    if (!(s < tmin(o.end) && tmin(o.start) < e)) continue;
    const who = `${C.classes().find((c) => c.id === o.classId)?.name || ""} ${o.section || ""} ${o.start}-${o.end}`;
    if (p.teacher && o.teacher === p.teacher) return `${T("This teacher already has a class at that time:", "এই শিক্ষকের ঐ সময়ে ক্লাস আছে:")} ${who}`;
    if (o.classId === p.classId && (!o.section || !p.section || o.section === p.section)) return `${T("This class already has a period at that time:", "এই শ্রেণির ঐ সময়ে পিরিয়ড আছে:")} ${who}`;
  }
  return "";
}
function periodForm(p, classId) {
  const { T, latin } = C, cid = p?.classId || classId, cls = C.classes().find((c) => c.id === cid);
  const all = C.viewDocs("periods", {}) || [], subs = C.subjectsOf(cls);
  C.openForm(`${cls?.name || ""}: ${T("Period", "পিরিয়ড")}`, [
    { key: "day", label: T("Day", "দিন"), value: p?.day || "sat", options: DAYS.map(([d, en, bn]) => [d, T(en, bn)]) },
    { key: "no", label: T("Period number", "পিরিয়ড নম্বর"), value: p?.no ?? "", mode: "numeric", required: true },
    subs.length ? { key: "subject", label: T("Subject", "বিষয়"), value: p?.subject || subs[0].name, options: [...new Set([p?.subject, ...subs.map((s) => s.name)].filter(Boolean))].map((s) => [s, s]) } : { key: "subject", label: T("Subject", "বিষয়"), value: p?.subject, required: true },
    { key: "teacher", label: T("Teacher", "শিক্ষক"), value: p?.teacher || "", options: [["", T("(none)", "(নেই)")], ...C.teachers().map((u) => [u.id, u.name])] },
    { key: "section", label: T("Section (optional)", "শাখা (ঐচ্ছিক)"), value: p?.section },
    { key: "start", label: T("Start time", "শুরুর সময়"), value: p?.start || "", type: "time", required: true },
    { key: "end", label: T("End time", "শেষের সময়"), value: p?.end || "", type: "time", required: true }],
    (v) => {
      const no = Number(latin(v.no));
      if (!Number.isInteger(no) || no < 1 || no > 20) return T("Period number must be 1 to 20.", "পিরিয়ড নম্বর ১ থেকে ২০ এর মধ্যে দিন।");
      if (!okTime(v.start) || !okTime(v.end) || tmin(v.end) <= tmin(v.start)) return T("The end time must be after the start time.", "শেষের সময় শুরুর পরে হতে হবে।");
      const id = `${cid}_${slug(v.section)}_${v.day}_${no}`;
      const doc = { classId: cid, section: v.section, day: v.day, no, subject: v.subject, teacher: v.teacher, start: v.start, end: v.end };
      const bad = conflicts({ ...doc, id }, all); if (bad) return bad;
      if (id !== p?.id && all.some((o) => o.id === id)) return T("That period number is already used on this day.", "ঐ দিনে এই পিরিয়ড নম্বর আগেই আছে।");
      C.write(C.store().set("periods/" + id, doc).then(() => p && id !== p.id && C.store().del("periods/" + p.id)));
    }, p && (() => C.write(C.store().del("periods/" + p.id), T("Deleted", "মুছে ফেলা হয়েছে"))));
}
function countForm(classId) {
  const { T, latin } = C, all = C.viewDocs("periods", {}) || [];
  C.openForm(T("Periods per day", "দিনে পিরিয়ড সংখ্যা"), DAYS.map(([d, en, bn]) => ({ key: d, label: T(en, bn), value: Math.max(0, ...all.filter((p) => p.classId === classId && p.day === d).map((p) => p.no)) || "", mode: "numeric" })),
    (v) => {
      const adds = [];
      for (const [d] of DAYS) {
        const n = v[d] === "" ? 0 : Number(latin(v[d]));
        if (!Number.isInteger(n) || n < 0 || n > 20) return T("Use a number from 0 to 20.", "০ থেকে ২০ এর মধ্যে সংখ্যা দিন।");
        const have = Math.max(0, ...all.filter((p) => p.classId === classId && p.day === d).map((p) => p.no));
        if (n < have) return T("To lower the number, delete the extra periods one by one.", "সংখ্যা কমাতে বাড়তি পিরিয়ডগুলো একে একে মুছুন।");
        for (let i = 1; i <= n; i++) if (!all.some((p) => p.classId === classId && p.day === d && p.no === i && !p.section)) adds.push([d, i]);
      }
      adds.forEach(([d, i]) => C.store().set(`periods/${classId}_-_${d}_${i}`, { classId, section: "", day: d, no: i, subject: "", teacher: "", start: "", end: "" }).catch((e) => C.toast(C.explain(e), true)));
      C.toast(T("Empty slots added. Tap a slot to fill it in.", "খালি স্লট যোগ হয়েছে। পূরণ করতে স্লটে চাপুন।"));
    });
}

// ---------- fees ----------
const cents = (n) => Math.round(Number(n) * 100);
const taka = (c) => C.num((c / 100).toLocaleString("en-IN", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }));
const money = (c) => "৳" + taka(c);
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const monthName = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString(C.lang() === "bn" ? "bn-BD" : "en-GB", { month: "long", year: "numeric" });
const validMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
const METHODS = () => [["cash", C.T("Cash", "নগদ")], ["bkash", "bKash"], ["nagad", "Nagad"], ["bank", C.T("Bank", "ব্যাংক")], ["other", C.T("Other", "অন্যান্য")]];
const methodName = (m) => METHODS().find(([k]) => k === m)?.[1] || m || "";

function monthsFor(s) {
  // An explicit start month wins. Otherwise dues start at the later of the admission month and the madrasah fee start month.
  const later = [s.admissionDate?.slice(0, 7), C.data.config?.feeStart].filter(validMonth).sort().pop();
  const from = (validMonth(s.feeFrom) && s.feeFrom) || later || thisMonth();
  const out = []; let [y, m] = from.split("-").map(Number); const now = thisMonth();
  while (out.length < 60) { const k = `${y}-${String(m).padStart(2, "0")}`; if (k > now) break; out.push(k); if (++m > 12) { m = 1; y++; } }
  return out;
}
// ---- fee components ----
// A class has "fee plans": the amount of each component from an effective month onward. Months before the first plan keep the old single class fee.
const COMPONENTS = () => [["tuition", C.T("Basic tuition fee", "মূল বেতন")], ["residential", C.T("Residential fee", "আবাসিক ফি")], ["food", C.T("Food / meal fee", "খাবার ফি")],
  ["daycare", C.T("Day care fee", "ডে কেয়ার ফি")], ["transport", C.T("Transportation fee", "যাতায়াত ফি")]];
const compName = (k) => COMPONENTS().find(([x]) => x === k)?.[1] || k;
// What a student has at a month: the latest facility entry that started on or before that month (none before the first entry).
export const facilityAt = (s, m) => { const f = s.facilities || {}; const k = Object.keys(f).filter(validMonth).filter((x) => x <= m).sort().pop(); return k ? f[k] || {} : {}; };
export const isManual = (s) => s.feeMode === "manual" || (s.feeMode === undefined && s.monthlyFee !== undefined && s.monthlyFee !== "" && s.monthlyFee !== null);
// Fee of one student for one month: manual fee (if set and already in force), else the class plan, else the old class fee.
export function feeFor(s, cls, plans, m) {
  const plan = (plans || []).filter((p) => p.classId === s.classId && validMonth(p.effectiveFrom) && p.effectiveFrom <= m).sort((x, y) => x.effectiveFrom.localeCompare(y.effectiveFrom)).pop();
  let parts = [], auto = cents(cls?.monthlyFee || 0);
  if (plan) {
    const fac = facilityAt(s, m), a = plan.amounts || {}, keys = ["tuition"];
    if (fac.r === "residential") keys.push("residential", "food"); else if (fac.r === "daycare") keys.push("daycare", "food");
    if (fac.t) keys.push("transport");
    parts = keys.map((k) => [k, cents(a[k] || 0)]); auto = parts.reduce((x, [, v]) => x + v, 0);
  }
  if (isManual(s) && m >= (validMonth(s.feeOverrideFrom) ? s.feeOverrideFrom : "0000-00")) return { total: cents(s.monthlyFee || 0), parts, manual: true, auto, plan: !!plan };
  return { total: auto, parts, manual: false, auto, plan: !!plan };
}
// Per student: every month from the start month up to now, with fee, waiver, paid and balance. Payments are only added up, never changed.
export function ledger(students, classes, payments, waivers, plans = []) {
  const byClass = {}; classes.forEach((c) => (byClass[c.id] = c));
  const pay = {}, wv = {};
  payments.forEach((p) => { const k = p.studentId + "|" + p.month; pay[k] = (pay[k] || 0) + cents(p.amount); });
  waivers.forEach((w) => (wv[w.studentId + "|" + w.month] = cents(w.amount)));
  return students.map((s) => {
    const rows = monthsFor(s).map((m) => {
      const q = feeFor(s, byClass[s.classId], plans, m), fee = q.total;
      const waiver = Math.min(fee, wv[s.id + "|" + m] || 0), net = fee - waiver, paid = pay[s.id + "|" + m] || 0, balance = Math.max(0, net - paid);
      return { month: m, fee, waiver, net, paid, balance, manual: q.manual, parts: q.parts, auto: q.auto, status: net === 0 ? "free" : paid >= net ? "paid" : paid > 0 ? "partial" : "unpaid" };
    });
    const now = feeFor(s, byClass[s.classId], plans, thisMonth());
    return { student: s, fee: now.total, now, rows, due: rows.reduce((a, r) => a + r.balance, 0), paid: rows.reduce((a, r) => a + r.paid, 0) };
  });
}
const statusText = (s) => ({ paid: C.T("Paid", "পরিশোধিত"), partial: C.T("Partly paid", "আংশিক"), unpaid: C.T("Unpaid", "বাকি"), free: C.T("No fee", "ফি নেই") }[s]);

export function feeSummary() {            // for the admin dashboard
  const students = C.need("students", {}), pays = C.need("payments", {}), wv = C.need("waivers", {}), plans = C.need("feePlans", {});
  if (!students || !pays || !wv || !plans) return null;
  const led = ledger(students, C.data.classes, pays, wv, plans), m = thisMonth();
  return { collected: pays.filter((p) => p.payMonth === m).reduce((a, p) => a + cents(p.amount), 0), outstanding: led.reduce((a, l) => a + l.due, 0), money };
}

export function feesView() {
  const { h, T, num, card, empty, btn, ui, render, table } = C;
  const students = C.need("students", {}), pays = C.need("payments", {}), wv = C.need("waivers", {}), plans = C.need("feePlans", {});
  const sub = (ui.fsub ||= "month");
  const seg = h("div", { className: "seg" }, [["month", T("Month", "মাস")], ["student", T("Student", "শিক্ষার্থী")], ["due", T("Dues", "বকেয়া")], ["setup", T("Fee setup", "ফি নির্ধারণ")]]
    .map(([id, t]) => h("button", { type: "button", "aria-pressed": String(sub === id), onclick: () => { ui.fsub = id; ui.receipt = null; render(); } }, t)));
  if (!students || !pays || !wv || !plans) return [seg, card(empty(T("Loading…", "লোড হচ্ছে…")))];
  const cls = C.classes(), cname = (id) => cls.find((c) => c.id === id)?.name || "";
  const led = ledger(students, cls, pays, wv, plans).sort((a, b) => cname(a.student.classId).localeCompare(cname(b.student.classId), undefined, { numeric: true }) || a.student.roll - b.student.roll);
  const classFilter = () => C.picker("fClass", T("Class", "শ্রেণি"), ui.fclass || "", [["", T("All classes", "সব শ্রেণি")], ...cls.map((c) => [c.id, c.name])], (v) => (ui.fclass = v));
  const inClass = (l) => !ui.fclass || l.student.classId === ui.fclass;

  if (ui.receipt) return receiptView(ui.receipt, pays);

  if (sub === "setup") {
    const planLine = (p) => COMPONENTS().filter(([k]) => Number(p.amounts?.[k]) > 0).map(([k, t]) => `${t} ${money(cents(p.amounts[k]))}`).join(" · ") || T("No amounts", "কোনো পরিমাণ নেই");
    return [seg, card(h("h2", {}, T("Fee components by class", "শ্রেণি অনুযায়ী ফি-র খাত")),
      empty(T("Set the amount of each component for a class from a chosen month. A student pays only the components that apply to them: everyone pays tuition; residential and day care students also pay food; transport is added for students who use it. Earlier months keep their earlier fees.",
        "কোন মাস থেকে প্রতিটি খাতের পরিমাণ কত হবে তা শ্রেণির জন্য ঠিক করুন। সবাই মূল বেতন দেবে; আবাসিক ও ডে কেয়ার শিক্ষার্থী খাবার ফিও দেবে; যাতায়াত ব্যবহার করলে তা যোগ হবে। আগের মাসের ফি আগের মতোই থাকবে।")),
      cls.map((c) => {
        const mine = plans.filter((p) => p.classId === c.id).sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom));
        return h("details", { open: !!C.drafts["fp" + c.id], ontoggle: (e) => (C.drafts["fp" + c.id] = e.target.open) }, h("summary", {}, `${c.name} (${num(mine.length)})`),
          mine.length ? mine.map((p) => h("div", { className: "item" }, h("strong", {}, `${T("From", "শুরু")} ${monthName(p.effectiveFrom)}`), h("span", { className: "muted" }, planLine(p)), btn(T("Edit", "সম্পাদনা"), () => planForm(c, p, mine[0]), "link")))
            : empty(T("No component fees yet. Until you add some, this class uses its old single fee.", "এখনো খাতভিত্তিক ফি নেই। যোগ না করা পর্যন্ত এই শ্রেণি আগের একক ফি ব্যবহার করবে।")),
          h("div", { className: "row" }, btn(T("Set fees", "ফি নির্ধারণ"), () => planForm(c, null, mine[0]), "primary")),
          h("div", { className: "line" }, h("span", { className: "muted" }, `${T("Old single class fee", "আগের একক শ্রেণি ফি")}: ${money(cents(c.monthlyFee || 0))}`), btn(T("Edit", "সম্পাদনা"), () => C.openForm(`${c.name}: ${T("Old single class fee", "আগের একক শ্রেণি ফি")}`, [{ key: "fee", label: T("Amount (৳)", "পরিমাণ (৳)"), value: c.monthlyFee ?? "", mode: "decimal", required: true }],
            (v) => { const n = Number(C.latin(v.fee)); if (!(n >= 0 && n <= 1e6)) return T("Enter an amount from 0 to 1,000,000.", "০ থেকে ১০,০০,০০০ এর মধ্যে পরিমাণ দিন।"); C.write(C.store().set("classes/" + c.id, { monthlyFee: Math.round(n * 100) / 100 })); }), "link")));
      }),
      h("h3", {}, T("Fee start month", "ফি শুরুর মাস")), empty(`${T("Dues are counted from this month, or from the admission month if that is later.", "বকেয়া এই মাস থেকে গণনা হয়। ভর্তির মাস পরে হলে ভর্তির মাস থেকে।")} ${C.data.config?.feeStart || T("Not set (starts this month)", "দেওয়া নেই (এ মাস থেকে শুরু)")}`),
      btn(T("Set start month", "শুরুর মাস দিন"), () => C.openForm(T("Fee start month", "ফি শুরুর মাস"), [{ key: "m", label: T("Month", "মাস"), value: C.data.config?.feeStart || thisMonth(), type: "month", required: true }],
        (v) => validMonth(v.m) ? C.write(C.store().set("config/madrasah", { feeStart: v.m })) : T("Choose a month.", "মাস বেছে নিন।"))))];
  }
  if (sub === "student") {
    const list = led.filter(inClass);
    if (!list.some((l) => l.student.id === ui.fstu)) ui.fstu = list[0]?.student.id;
    const cur = list.find((l) => l.student.id === ui.fstu);
    return [seg, card(classFilter(), list.length ? C.picker("fStu", T("Student", "শিক্ষার্থী"), ui.fstu, list.map((l) => [l.student.id, `${num(l.student.roll)}. ${l.student.name} (${cname(l.student.classId)})`]), (v) => (ui.fstu = v)) : empty(T("No students.", "কোনো শিক্ষার্থী নেই।"))),
      cur && card(h("h2", {}, cur.student.name, cur.now.manual && h("span", { className: "badge" }, T("Manual fee", "ম্যানুয়াল ফি"))),
        h("p", { className: "muted" }, `${cname(cur.student.classId)}${cur.student.section ? " · " + T("Section", "শাখা") + " " + cur.student.section : ""} · ${T("Roll", "রোল")} ${num(cur.student.roll)} · ${T("Monthly fee", "মাসিক ফি")} ${money(cur.fee)}`),
        feeBreakdown(cur),
        h("p", {}, `${T("Paid", "পরিশোধ")} ${money(cur.paid)} · ${T("Outstanding", "বকেয়া")} ${money(cur.due)}`),
        h("div", { className: "row" }, btn(T("Facilities and fee", "সুবিধা ও ফি"), () => studentFeeForm(cur.student), "primary"),
          btn(T("Print history", "ইতিহাস প্রিন্ট"), () => { ui.receipt = { history: cur.student.id }; render(); })),
        table([T("Month", "মাস"), T("Fee", "ফি"), T("Waiver", "মওকুফ"), T("Paid", "পরিশোধ"), T("Due", "বকেয়া"), T("Status", "অবস্থা"), ""], [...cur.rows].reverse().map((r) => [monthName(r.month), money(r.fee) + (r.manual ? " ✎" : ""), money(r.waiver), money(r.paid), money(r.balance), statusText(r.status),
          h("span", { className: "row" }, r.balance > 0 && btn(T("Pay", "জমা"), () => payForm(cur.student, r, pays), "primary"), btn(T("Waiver", "মওকুফ"), () => waiverForm(cur.student, r)))])),
        h("h3", {}, T("Payments", "পরিশোধের তালিকা")), pays.filter((p) => p.studentId === cur.student.id).sort((a, b) => b.date.localeCompare(a.date)).map((p) => h("div", { className: "line" },
          h("span", {}, `${p.date} · ${monthName(p.month)} · ${money(cents(p.amount))} · ${methodName(p.method)}`), btn(T("Receipt", "রসিদ"), () => { ui.receipt = { pay: p.id }; render(); }, "link"))))];
  }
  if (sub === "due") {
    const list = led.filter(inClass).filter((l) => l.due > 0);
    const rows = list.map((l) => [cname(l.student.classId), num(l.student.roll), l.student.name, l.rows.filter((r) => r.balance > 0).length, money(l.due)]);
    const head = [T("Class", "শ্রেণি"), T("Roll", "রোল"), T("Name", "নাম"), T("Months due", "বকেয়া মাস"), T("Outstanding", "বকেয়া")];
    return [seg, card(classFilter(), h("p", {}, `${T("Total outstanding", "মোট বকেয়া")}: ${money(list.reduce((a, l) => a + l.due, 0))}`), table(head, rows.length ? rows : [["", "", T("No dues", "কোনো বকেয়া নেই"), "", ""]]),
      h("div", { className: "row" }, btn(T("Print / PDF", "প্রিন্ট / PDF"), () => { ui.receipt = { report: "due" }; render(); }, "primary"),
        btn(T("Excel", "Excel"), () => download(xlsxBlob(T("Dues", "বকেয়া"), [head, ...list.map((l) => [cname(l.student.classId), l.student.roll, l.student.name, l.rows.filter((r) => r.balance > 0).length, l.due / 100])]), "due-fees.xlsx"))))];
  }
  // monthly collection
  const m = (ui.fmonth ||= thisMonth());
  const done = pays.filter((p) => p.payMonth === m && (!ui.fclass || p.classId === ui.fclass)).sort((a, b) => a.date.localeCompare(b.date));
  const stuName = (id) => students.find((s) => s.id === id)?.name || T("(deleted student)", "(মুছে ফেলা শিক্ষার্থী)");
  return [seg, card(h("div", { className: "grid2" }, h("label", {}, T("Collected in", "যে মাসে আদায়"), h("input", { id: "fMonth", type: "month", value: m, onchange: (e) => { if (validMonth(e.target.value)) { ui.fmonth = e.target.value; render(); } } })), classFilter()),
    h("p", {}, `${T("Total collected", "মোট আদায়")}: ${money(done.reduce((a, p) => a + cents(p.amount), 0))} (${num(done.length)})`),
    done.length ? done.map((p) => h("div", { className: "line" }, h("span", {}, `${p.date} · ${stuName(p.studentId)} · ${monthName(p.month)} · ${money(cents(p.amount))} · ${methodName(p.method)}`), btn(T("Receipt", "রসিদ"), () => { ui.receipt = { pay: p.id }; render(); }, "link"))) : empty(T("No payments this month.", "এ মাসে কোনো আদায় নেই।")),
    h("div", { className: "row" }, btn(T("Print / PDF", "প্রিন্ট / PDF"), () => { ui.receipt = { report: "month" }; render(); }, "primary"),
      btn(T("Excel", "Excel"), () => download(xlsxBlob(T("Collection", "আদায়"), [[T("Date", "তারিখ"), T("Student", "শিক্ষার্থী"), T("Class", "শ্রেণি"), T("For month", "যে মাসের"), T("Amount", "পরিমাণ"), T("Method", "মাধ্যম"), T("Receipt", "রসিদ")],
        ...done.map((p) => [p.date, stuName(p.studentId), cname(p.classId), p.month, Number(p.amount), methodName(p.method), p.receiptNo])]), `collection-${m}.xlsx`))))];
}
const RES = () => [["none", C.T("Non-residential", "অনাবাসিক")], ["residential", C.T("Residential", "আবাসিক")], ["daycare", C.T("Day care", "ডে কেয়ার")]];
function feeBreakdown(cur) {
  const { h, T } = C, q = cur.now, f = facilityAt(cur.student, thisMonth());
  const tags = `${RES().find(([k]) => k === (f.r || "none"))[1]} · ${f.t ? T("With transportation", "যাতায়াত সহ") : T("Without transportation", "যাতায়াত ছাড়া")}`;
  return h("div", { className: "feebox" }, h("small", { className: "muted" }, tags),
    q.parts.length ? q.parts.map(([k, v]) => h("div", { className: "line" }, h("span", {}, compName(k)), h("b", {}, money(v)))) : h("small", { className: "muted" }, T("Using the old single class fee.", "আগের একক শ্রেণি ফি ব্যবহার হচ্ছে।")),
    q.parts.length ? h("div", { className: "line" }, h("strong", {}, T("Automatic total", "স্বয়ংক্রিয় মোট")), h("strong", {}, money(q.auto))) : null,
    q.manual ? h("div", { className: "line" }, h("strong", {}, T("Manual fee (used)", "ম্যানুয়াল ফি (ব্যবহৃত)")), h("strong", {}, money(q.total))) : null);
}
function studentFeeForm(st) {
  const { T } = C, f = facilityAt(st, thisMonth()), manual = isManual(st);
  C.openForm(`${st.name}: ${T("Facilities and fee", "সুবিধা ও ফি")}`, [
    { key: "r", label: T("Residence", "আবাসন"), value: f.r || "none", options: RES() },
    { key: "t", label: T("Transportation", "যাতায়াত"), value: f.t ? "yes" : "no", options: [["no", T("Without transportation", "যাতায়াত ছাড়া")], ["yes", T("With transportation", "যাতায়াত সহ")]] },
    { key: "from", label: T("These facilities apply from", "এই সুবিধা যে মাস থেকে"), value: thisMonth(), type: "month", required: true },
    { key: "mode", label: T("Monthly fee", "মাসিক ফি"), value: manual ? "manual" : "auto", options: [["auto", T("Automatic (from the class fees)", "স্বয়ংক্রিয় (শ্রেণির ফি থেকে)")], ["manual", T("Manual (special fee for this student only)", "ম্যানুয়াল (শুধু এই শিক্ষার্থীর বিশেষ ফি)")]] },
    { key: "fee", label: T("Manual monthly fee (৳)", "ম্যানুয়াল মাসিক ফি (৳)"), value: st.monthlyFee ?? "", mode: "decimal" },
    { key: "ofrom", label: T("Manual fee applies from", "ম্যানুয়াল ফি যে মাস থেকে"), value: validMonth(st.feeOverrideFrom) ? st.feeOverrideFrom : thisMonth(), type: "month" },
    { key: "start", label: T("Fee start month (optional)", "ফি শুরুর মাস (ঐচ্ছিক)"), value: st.feeFrom || "", type: "month" }],
    (v) => {
      if (!validMonth(v.from)) return T("Choose a valid month.", "সঠিক মাস দিন।");
      if (v.start && !validMonth(v.start)) return T("Choose a valid month.", "সঠিক মাস দিন।");
      const doc = { facilities: { [v.from]: { r: v.r, t: v.t === "yes" } }, feeMode: v.mode, feeFrom: v.start || C.DEL };
      if (v.mode === "manual") {
        const n = Number(C.latin(v.fee));
        if (v.fee === "" || !(n >= 0 && n <= 1e6)) return T("Enter the manual fee from 0 to 1,000,000.", "০ থেকে ১০,০০,০০০ এর মধ্যে ম্যানুয়াল ফি দিন।");
        if (!validMonth(v.ofrom)) return T("Choose the month the manual fee starts.", "ম্যানুয়াল ফি কোন মাস থেকে শুরু তা বেছে নিন।");
        doc.monthlyFee = Math.round(n * 100) / 100; doc.feeOverrideFrom = v.ofrom;
      }
      C.write(C.store().set("students/" + st.id, doc));
    });
}
function planForm(c, plan, latest) {
  const { T } = C, base = plan || latest, a = base?.amounts || {};
  C.openForm(`${c.name}: ${T("Component fees", "খাতভিত্তিক ফি")}`, [
    { key: "month", label: T("Starts from (month)", "যে মাস থেকে কার্যকর"), value: plan?.effectiveFrom || thisMonth(), type: "month", required: true },
    ...COMPONENTS().map(([k, t]) => ({ key: k, label: `${t} (৳)`, value: a[k] ?? "", mode: "decimal" }))],
    (v) => {
      if (!validMonth(v.month)) return T("Choose a valid month.", "সঠিক মাস দিন।");
      const amounts = {};
      for (const [k] of COMPONENTS()) {
        const n = v[k] === "" ? 0 : Number(C.latin(v[k]));
        if (!(n >= 0 && n <= 1e6)) return T("Enter amounts from 0 to 1,000,000.", "০ থেকে ১০,০০,০০০ এর মধ্যে পরিমাণ দিন।");
        amounts[k] = Math.round(n * 100) / 100;
      }
      const id = `${c.id}_${v.month}`;
      C.write(C.store().set("feePlans/" + id, { classId: c.id, effectiveFrom: v.month, amounts }).then(() => plan && id !== plan.id && C.store().del("feePlans/" + plan.id)));
    }, plan && (() => C.write(C.store().del("feePlans/" + plan.id), C.T("Deleted", "মুছে ফেলা হয়েছে"))));
}
function payForm(student, r, pays) {
  const { T } = C;
  C.openForm(`${student.name}: ${monthName(r.month)}`, [
    { key: "amount", label: `${T("Amount (৳). Due", "পরিমাণ (৳)। বকেয়া")} ${money(r.balance)}`, value: r.balance / 100, mode: "decimal", required: true },
    { key: "date", label: T("Payment date", "পরিশোধের তারিখ"), value: new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), type: "date", required: true },
    { key: "method", label: T("Method", "মাধ্যম"), value: "cash", options: METHODS() }],
    (v) => {
      const a = cents(C.latin(v.amount));
      if (!Number.isFinite(a) || a <= 0) return T("Enter an amount above 0.", "০ এর বেশি পরিমাণ দিন।");
      if (a > r.balance) return `${T("This is more than the amount due:", "এটি বকেয়ার চেয়ে বেশি:")} ${money(r.balance)}`;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return T("Choose a date.", "তারিখ দিন।");
      const id = C.store().newId("payments");
      const receiptNo = "R-" + v.date.replace(/-/g, "") + "-" + id.slice(0, 4).toUpperCase();
      C.write(C.store().set("payments/" + id, { studentId: student.id, classId: student.classId, month: r.month, payMonth: v.date.slice(0, 7), amount: a / 100, date: v.date, method: v.method, receiptNo, by: C.me().uid }));
      C.ui.receipt = { pay: id }; C.render();
    });
}
function waiverForm(student, r) {
  const { T } = C;
  C.openForm(`${student.name}: ${monthName(r.month)}`, [{ key: "amount", label: `${T("Waiver amount (৳). Fee", "মওকুফের পরিমাণ (৳)। ফি")} ${money(r.fee)}`, value: r.waiver / 100, mode: "decimal", required: true }, { key: "reason", label: T("Reason", "কারণ"), value: "" }],
    (v) => {
      const a = cents(C.latin(v.amount));
      if (!Number.isFinite(a) || a < 0 || a > r.fee) return T("The waiver must be between 0 and the fee.", "মওকুফ ০ থেকে ফি-র মধ্যে হতে হবে।");
      C.write(C.store().set(`waivers/${student.id}_${r.month}`, { studentId: student.id, classId: student.classId, month: r.month, amount: a / 100, reason: v.reason, by: C.me().uid }));
    });
}
function receiptView(rc, pays) {
  const { h, T, num, card, empty, table, ui, render } = C;
  const back = () => { ui.receipt = null; render(); };
  const students = C.viewDocs("students", {}) || [], cls = C.classes(), cname = (id) => cls.find((c) => c.id === id)?.name || "";
  if (rc.pay) {
    const p = pays.find((x) => x.id === rc.pay), s = p && students.find((x) => x.id === p.studentId);
    if (!p) return [printBar(back), card(empty(T("Receipt not found.", "রসিদ পাওয়া যায়নি।")))];
    return [printBar(back), h("section", { className: "card sheet" }, letterhead(), h("h3", {}, T("Fee receipt", "ফি রসিদ")),
      h("dl", {}, [[T("Receipt no.", "রসিদ নং"), p.receiptNo], [T("Date", "তারিখ"), p.date], [T("Student", "শিক্ষার্থী"), s?.name || ""], [T("Class", "শ্রেণি"), `${cname(p.classId)} · ${T("Roll", "রোল")} ${num(s?.roll ?? "")}`],
        [T("Fee for", "যে মাসের ফি"), monthName(p.month)], [T("Method", "মাধ্যম"), methodName(p.method)], [T("Amount paid", "পরিশোধিত"), money(cents(p.amount))]].map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("div", { className: "signs" }, h("span", {}, T("Received by", "গ্রহণকারী")), h("span", {}, T("Guardian", "অভিভাবক"))))];
  }
  if (rc.history) {
    const s = students.find((x) => x.id === rc.history), l = s && ledger([s], cls, pays, C.viewDocs("waivers", {}) || [], C.viewDocs("feePlans", {}) || [])[0];
    if (!l) return [printBar(back), card(empty(T("Not found.", "পাওয়া যায়নি।")))];
    return [printBar(back), h("section", { className: "card sheet" }, letterhead(), h("h3", {}, T("Payment history", "পরিশোধের ইতিহাস")), h("p", {}, `${s.name} · ${cname(s.classId)} · ${T("Roll", "রোল")} ${num(s.roll)}`),
      table([T("Month", "মাস"), T("Fee", "ফি"), T("Waiver", "মওকুফ"), T("Paid", "পরিশোধ"), T("Due", "বকেয়া"), T("Status", "অবস্থা")], l.rows.map((r) => [monthName(r.month), money(r.fee), money(r.waiver), money(r.paid), money(r.balance), statusText(r.status)])),
      h("p", {}, `${T("Total paid", "মোট পরিশোধ")}: ${money(l.paid)} · ${T("Outstanding", "বকেয়া")}: ${money(l.due)}`))];
  }
  if (rc.report === "month") {
    const m = ui.fmonth, done = pays.filter((p) => p.payMonth === m && (!ui.fclass || p.classId === ui.fclass)).sort((a, b) => a.date.localeCompare(b.date));
    return [printBar(back), h("section", { className: "card sheet" }, letterhead(), h("h3", {}, `${T("Monthly collection", "মাসিক আদায়")}: ${monthName(m)}`),
      table([T("Date", "তারিখ"), T("Student", "শিক্ষার্থী"), T("Class", "শ্রেণি"), T("For month", "যে মাসের"), T("Amount", "পরিমাণ"), T("Method", "মাধ্যম")], done.map((p) => [p.date, students.find((s) => s.id === p.studentId)?.name || "", cname(p.classId), monthName(p.month), money(cents(p.amount)), methodName(p.method)])),
      h("p", {}, `${T("Total collected", "মোট আদায়")}: ${money(done.reduce((a, p) => a + cents(p.amount), 0))}`))];
  }
  const led = ledger(students, cls, pays, C.viewDocs("waivers", {}) || []).filter((l) => l.due > 0 && (!ui.fclass || l.student.classId === ui.fclass));
  return [printBar(back), h("section", { className: "card sheet" }, letterhead(), h("h3", {}, T("Due fee report", "বকেয়া ফি রিপোর্ট")),
    table([T("Class", "শ্রেণি"), T("Roll", "রোল"), T("Name", "নাম"), T("Months due", "বকেয়া মাস"), T("Outstanding", "বকেয়া")], led.map((l) => [cname(l.student.classId), num(l.student.roll), l.student.name, num(l.rows.filter((r) => r.balance > 0).length), money(l.due)])),
    h("p", {}, `${T("Total outstanding", "মোট বকেয়া")}: ${money(led.reduce((a, l) => a + l.due, 0))}`))];
}

// ---------- notifications ----------
const DEFAULT_PREFS = { msg: true, group: true, notice: true, push: true };
export const prefs = () => ({ ...DEFAULT_PREFS, ...(C.state.prefs || {}) });
const typeOn = (n) => (n.type === "msg" ? prefs().msg : n.type === "group" ? prefs().group : n.type === "notice" ? prefs().notice : true);
export const visibleNotifs = () => C.state.notifs.filter(typeOn).sort((a, b) => b.at - a.at);
export const unreadCount = (type) => visibleNotifs().filter((n) => !n.read && (!type || n.type === type)).length;
export const unreadForChat = (chat) => visibleNotifs().filter((n) => !n.read && n.link === "chat:" + chat).length;

// Writes one notification per recipient. The id is fixed per recipient and source, so a retry never duplicates it.
export function notify(recipients, { type, source, title, text, link }) {
  const me = C.me().uid;
  [...new Set(recipients)].filter((u) => u && u !== me).forEach((uid) => {
    C.store().set(`userNotifs/${uid}/items/${type}_${source}`, { type, title: String(title).slice(0, 100), text: String(text).slice(0, 140), link, from: me, at: C.NOW, read: false }).catch(() => {});
  });
}
export function markRead(list) {
  list.filter((n) => !n.read && !C.state.marking.has(n.id)).forEach((n) => { C.state.marking.add(n.id); C.store().set(`userNotifs/${C.me().uid}/items/${n.id}`, { read: true }).catch(() => C.state.marking.delete(n.id)); });
}
export function onNotifs(list, first) {
  const seen = C.state.seen;
  list.forEach((n) => {
    if (seen.has(n.id)) return; seen.add(n.id);
    if (first || n.read || !typeOn(n) || !prefs().push || Date.now() - (n.at || 0) > 120000) return;
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      navigator.serviceWorker?.ready.then((r) => r.showNotification(n.title, { body: n.text, tag: n.id, data: n.link, icon: "icon-192.png" })).catch(() => {});
    } else if (!document.hidden) C.toast(`🔔 ${n.title}`);
  });
}
export function openNotif(n) {
  markRead([n]);
  const [kind, id] = String(n.link || "").split(":");
  if (kind === "chat" && id) { C.ui.tab = "chat"; C.ui.chat = id; } else if (kind === "notice") { C.ui.tab = "home"; C.ui.chat = null; C.ui.focusNotice = id; } else C.ui.tab = "home";
  C.render(); window.scrollTo(0, 0);
}
export function notifView() {
  const { h, T, card, empty, btn } = C, list = visibleNotifs();
  const icon = { msg: "✉", group: "👥", notice: "📢" };
  return card(h("div", { className: "row" }, h("h2", {}, T("Notifications", "বিজ্ঞপ্তি")), list.some((n) => !n.read) && btn(T("Mark all read", "সব পড়া হয়েছে"), () => markRead(list))),
    list.length ? list.map((n) => h("button", { type: "button", className: "chatrow notif" + (n.read ? "" : " unread"), onclick: () => openNotif(n) }, h("strong", {}, `${icon[n.type] || ""} ${n.title}`), h("span", { className: "muted" }, n.text),
      h("small", { className: "muted" }, new Date(n.at || Date.now()).toLocaleString(C.lang() === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })))) : empty(T("No notifications yet.", "এখনো কোনো বিজ্ঞপ্তি নেই।")));
}
export function prefsCard() {
  const { h, T, card, btn } = C, p = prefs();
  const box = (key, label) => h("label", { className: "check" }, h("input", { type: "checkbox", id: "pref_" + key, checked: !!p[key], onchange: (e) => C.write(C.store().set("userPrefs/" + C.me().uid, { [key]: e.target.checked })) }), label);
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  return card(h("h2", {}, T("Notification settings", "বিজ্ঞপ্তি সেটিংস")), box("msg", T("Private messages", "ব্যক্তিগত বার্তা")), box("group", T("Group messages", "গ্রুপ বার্তা")), box("notice", T("Official notices", "অফিসিয়াল নোটিশ")),
    box("push", T("Phone / browser alerts while the app is open", "অ্যাপ খোলা থাকলে ফোন/ব্রাউজার অ্যালার্ট")),
    perm === "default" && btn(T("Allow alerts on this device", "এই ডিভাইসে অ্যালার্ট চালু করুন"), async () => { await Notification.requestPermission(); C.render(); }),
    perm === "denied" && h("p", { className: "muted" }, T("Alerts are blocked in this browser's site settings.", "ব্রাউজারের সাইট সেটিংসে অ্যালার্ট বন্ধ আছে।")),
    h("p", { className: "muted" }, T("Alerts work while the app is open or running in the background. Messages that arrive when the app is fully closed show up in the bell when you open it.", "অ্যাপ খোলা বা ব্যাকগ্রাউন্ডে থাকলে অ্যালার্ট আসে। অ্যাপ পুরো বন্ধ থাকলে খুললে ঘণ্টায় দেখা যাবে।")));
}

// ---------- full data backup (admin) ----------
export function backupCard() {
  const { h, T, card, btn } = C;
  return card(h("h2", {}, T("Backup", "ব্যাকআপ")), h("p", { className: "muted" }, T("Downloads a copy of all records except private chats. Keep it somewhere safe. It uses one read per record.", "ব্যক্তিগত চ্যাট ছাড়া সব তথ্যের কপি নামায়। নিরাপদ জায়গায় রাখুন। প্রতিটি তথ্যের জন্য একটি রিড খরচ হয়।")),
    btn(T("Download backup", "ব্যাকআপ ডাউনলোড"), async (e) => {
      e.target.disabled = true;
      try {
        const out = { app: "madrasah", version: 2, at: new Date().toISOString() };
        out.skipped = [];   // collections the current security rules do not allow yet (the new v2 ones, before the rules are updated)
        for (const name of ["config", "users", "classes", "students", "exams", "marks", "attendance", "notices", "periods", "payments", "waivers"]) {
          try { out[name] = await C.store().getAll(name); } catch (err) { if (["config", "users", "classes", "students"].includes(name)) throw err; out[name] = []; out.skipped.push(name); }
        }
        download(new Blob([JSON.stringify(out)], { type: "application/json" }), `madrasah-backup-${new Date().toISOString().slice(0, 10)}.json`);
        C.toast(T("Backup downloaded.", "ব্যাকআপ ডাউনলোড হয়েছে।"));
      } catch (err) { C.toast(C.explain(err), true); } finally { e.target.disabled = false; }
    }, "primary"));
}
