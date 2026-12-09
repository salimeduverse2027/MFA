import { DEL, NOW, firebaseStore, demoStore } from "./data.js";
import { results } from "./logic.js";
import * as X from "./extras.js";

// ---------- language ----------
let lang = "bn";
try { lang = localStorage.getItem("madrasah-lang") || "bn"; } catch (e) {}
const T = (en, bn) => (lang === "bn" ? bn : en);
const num = (v) => (lang === "bn" ? String(v).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]) : String(v));
const latin = (s) => String(s).replace(/[০-৯]/g, (c) => "০১২৩৪৫৬৭৮৯".indexOf(c)).trim();
const DAYS = [["sat", "Saturday", "শনিবার"], ["sun", "Sunday", "রবিবার"], ["mon", "Monday", "সোমবার"], ["tue", "Tuesday", "মঙ্গলবার"], ["wed", "Wednesday", "বুধবার"], ["thu", "Thursday", "বৃহস্পতিবার"]];

// ---------- DOM helpers (all text goes through textContent) ----------
const $ = (s) => document.querySelector(s);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const btn = (label, onclick, cls = "") => h("button", { type: "button", className: cls, onclick }, label);
const card = (...kids) => h("section", { className: "card" }, ...kids);
const empty = (text) => h("p", { className: "muted" }, text);
function toast(text, bad) {
  const t = $("#toast"); t.textContent = text; t.className = bad ? "bad" : ""; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 4000);
}
const explain = (e) => {
  const c = e?.code || "";
  if (c.includes("permission-denied")) return T("You don't have permission to do this.", "এই কাজের অনুমতি আপনার নেই।");
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return T("Wrong email or password.", "ইমেইল বা পাসওয়ার্ড ভুল।");
  if (c.includes("email-already")) return T("This email already has an account. Sign in instead.", "এই ইমেইলে আগেই অ্যাকাউন্ট আছে। সাইন ইন করুন।");
  if (c.includes("weak-password")) return T("Use a password of at least 6 characters.", "কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।");
  if (c.includes("invalid-email")) return T("Check the email address.", "ইমেইল ঠিকানা যাচাই করুন।");
  if (c.includes("network")) return T("No internet connection.", "ইন্টারনেট সংযোগ নেই।");
  return T("Something went wrong. ", "সমস্যা হয়েছে। ") + c;
};
// Writes are not awaited, so they also work offline and sync later.
function write(promise, ok) {
  promise.catch((e) => toast(explain(e), true));
  toast(ok || (navigator.onLine ? T("Saved", "সংরক্ষণ হয়েছে") : T("Saved on this phone. It will sync when online.", "ফোনে রাখা হলো। অনলাইনে এলে জমা হবে।")));
}

// ---------- state ----------
let store, me = null, profile, isAdmin = false;
const state = { prefs: null, notifs: [], seen: new Set(), marking: new Set(), notifFirst: true };
const viewDocs = (path, opt = {}) => viewSubs.get(path + JSON.stringify(opt))?.docs;
const data = { config: null, classes: [], exams: [], users: [], notices: [], sections: [] };
const ui = { tab: "home", sub: "students", classId: "", examId: "", subjectId: "", date: "", chat: null, sheet: null, marksMode: "entry", auth: "in" };
const drafts = {};
let pubOff = null, appSubs = [], viewSubs = new Map(), wanted = new Set(), phase = "loading", loadError = "";

const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true });
const classes = () => [...data.classes].sort(byName);
const exams = () => [...data.exams].sort((a, b) => String(b.year).localeCompare(String(a.year)) || byName(a, b));
const subjectsOf = (c) => Object.entries(c?.subjects || {}).filter(([, s]) => s && s.name).map(([id, s]) => ({ id, ...s })).sort(byName);
const teachers = () => data.users.filter((u) => u.approved).sort(byName);
// Sections belong to one class each. A student keeps the section NAME in "section" (as before) and the new "sectionId" link.
const sectionsOf = (classId) => data.sections.filter((s) => s.classId === classId).sort(byName);
// Classes a person may take attendance for: admins all, teachers only the classes the admin assigned to them.
const attClasses = () => (isAdmin ? classes() : classes().filter((c) => (profile?.attendanceClasses || []).includes(c.id)));
const userName = (id) => data.users.find((u) => u.id === id)?.name || T("Unknown", "অজানা");

// Subscribe to data only while a screen needs it.
function need(path, opt = {}) {
  const key = path + JSON.stringify(opt);
  wanted.add(key);
  let s = viewSubs.get(key);
  if (!s) {
    s = { docs: null, off: null };
    viewSubs.set(key, s);
    s.off = store.watch(path, opt, (docs, meta) => {
      // An empty cached answer is not proof that nothing exists.
      if (!(meta.fromCache && !docs.length && navigator.onLine)) { s.docs = docs; schedule(); }
    }, (e) => { s.docs = []; toast(explain(e), true); schedule(); });
  }
  return s.docs;
}

// ---------- rendering ----------
let queued = false;
const typing = () => { const a = document.activeElement; return a && $("#main").contains(a) && a.matches("input:not([type=date]):not([type=month]):not([type=time]):not([type=checkbox]),textarea"); };
function schedule() {
  if (queued) return; queued = true;
  setTimeout(() => {
    queued = false;
    if (ui.chat && typing()) return updateChat();
    if (typing()) return;               // don't rebuild a field while someone types in it
    render();
  }, 30);
}
document.addEventListener("focusout", () => setTimeout(schedule, 250));

function render() {
  document.documentElement.lang = lang;
  const name = X.orgName() || T("Madrasah Faculty", "মাদ্রাসা শিক্ষক অ্যাপ");
  const lg = X.logoSrc(); $("#logo").hidden = !lg; if (lg && $("#logo").getAttribute("src") !== lg) $("#logo").src = lg;
  $("#title").textContent = name;
  $("#langBtn").textContent = lang === "bn" ? "English" : "বাংলা";
  $("#demo").hidden = !store?.demo;
  $("#demo").textContent = T("DEMO: sample data. Changes are lost when you close the app.", "ডেমো: নমুনা তথ্য। অ্যাপ বন্ধ করলে পরিবর্তন মুছে যাবে।");
  $("#offline").hidden = navigator.onLine;
  $("#offline").textContent = T("Offline. Changes will sync later.", "অফলাইন। পরিবর্তন পরে জমা হবে।");
  const inApp = phase === "app";
  $("#nav").hidden = !inApp;
  $("#menuBtn").hidden = !inApp;
  $("#bellBtn").hidden = !inApp;
  const unread = X.unreadCount(); $("#bellBtn").textContent = "🔔" + (unread ? " " + num(unread > 99 ? "99+" : unread) : ""); $("#bellBtn").setAttribute("aria-label", T("Notifications", "বিজ্ঞপ্তি"));
  $("#menuBtn").textContent = isAdmin ? T("Manage", "পরিচালনা") : T("Account", "অ্যাকাউন্ট");
  const y = window.scrollY, focused = document.activeElement?.id;
  wanted = new Set();
  let view;
  if (phase === "loading") view = [empty(loadError || T("Loading…", "লোড হচ্ছে…")), loadError && btn(T("Try again", "আবার চেষ্টা করুন"), () => location.reload())];
  else if (phase === "auth") view = authView();
  else if (phase === "profile") view = profileView();
  else if (phase === "pending") view = pendingView();
  else view = ({ home: homeView, people: peopleView, attendance: attendanceView, marks: marksView, chat: chatView, manage: manageView, routine: X.routineView, fees: () => (isAdmin ? X.feesView() : homeView()), notif: X.notifView })[ui.tab]();
  $("#main").replaceChildren(...[view].flat(Infinity).filter(Boolean));
  for (const [key, s] of viewSubs) if (!wanted.has(key)) { s.off?.(); viewSubs.delete(key); }
  const tabs = [["home", "Home", "হোম"], ["people", "People", "তালিকা"], ["routine", "Routine", "রুটিন"], ["attendance", "Attendance", "হাজিরা"], ["marks", "Marks", "নম্বর"], ...(isAdmin ? [["fees", "Fees", "ফি"]] : []), ["chat", "Chat", "বার্তা"]];
  $("#nav").replaceChildren(...tabs.map(([id, en, bn]) => h("button", { type: "button", "aria-current": ui.tab === id ? "page" : null, onclick: () => go(id) }, T(en, bn), id === "chat" && X.unreadCount("msg") + X.unreadCount("group") ? h("span", { className: "badge" }, num(X.unreadCount("msg") + X.unreadCount("group"))) : null)));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  window.scrollTo(0, y);
}
function go(tab) { ui.tab = tab; ui.chat = null; ui.sheet = null; ui.report = null; ui.receipt = null; render(); window.scrollTo(0, 0); }

function picker(id, label, value, options, onchange) {
  return h("label", {}, label, h("select", { id, onchange: (e) => { onchange(e.target.value); e.target.blur(); render(); } },
    options.map(([v, t]) => h("option", { value: v, selected: v === value }, t))));
}
const pick = (list, key) => { if (!list.some((x) => x.id === ui[key])) ui[key] = list[0]?.id || ""; return list.find((x) => x.id === ui[key]); };
const classPicker = () => picker("classPick", T("Class", "শ্রেণি"), ui.classId, classes().map((c) => [c.id, c.name]), (v) => (ui.classId = v));
const noClasses = () => card(empty(T("No classes yet. The admin can add them under Manage.", "এখনো কোনো শ্রেণি নেই। অ্যাডমিন ‘পরিচালনা’ থেকে যোগ করবেন।")));

// Pop-up form used for all add and edit actions.
function openForm(title, fields, onSave, onDelete) {
  const dlg = $("#dlg"), inputs = {};
  const rows = fields.map((f) => {
    const props = { id: "f_" + f.key, required: !!f.required };
    let el;
    if (f.checks) {
      el = h("div", { className: "checks", id: "f_" + f.key }, f.checks.map(([v, t]) => h("label", { className: "check" }, h("input", { type: "checkbox", value: v, checked: (f.value || []).includes(v) }), t)));
      el.getValue = () => [...el.querySelectorAll("input:checked")].map((i) => i.value);
      inputs[f.key] = el;
      return h("fieldset", {}, h("legend", {}, f.label), el);
    }
    if (f.options) el = h("select", props, f.options.map(([v, t]) => h("option", { value: v, selected: v === (f.value ?? "") }, t)));
    else if (f.area) el = h("textarea", { ...props, rows: f.rows || 4, maxLength: 3000, value: f.value ?? "" });
    else el = h("input", { ...props, type: f.type || "text", inputMode: f.mode || "text", maxLength: 200, value: f.value ?? "" });
    inputs[f.key] = el;
    if (f.onchange) el.addEventListener("change", () => f.onchange(el.value, inputs));
    return h("label", {}, f.label, el);
  });
  let armed = false;
  const form = h("form", { onsubmit: (e) => {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.getValue ? el.getValue() : el.value.trim()]));
    const problem = onSave(v);
    if (problem) return toastIn(problem);
    dlg.close();
  } }, h("h2", {}, title), rows, h("p", { className: "error", id: "dlgError" }),
    h("div", { className: "row" }, h("button", { type: "submit", className: "primary" }, T("Save", "সংরক্ষণ")), btn(T("Cancel", "বাতিল"), () => dlg.close()),
      onDelete && btn(T("Delete", "মুছুন"), (e) => {
        if (!armed) { armed = true; e.target.textContent = T("Tap again to delete", "মুছতে আবার চাপুন"); return; }
        const problem = onDelete(); if (problem) return toastIn(problem); dlg.close();
      }, "danger")));
  dlg.replaceChildren(form); dlg.showModal();
}
const toastIn = (t) => { $("#dlgError").textContent = t; };

// ---------- sign in ----------
function field(key, label, type = "text", auto = "off") {
  return h("label", {}, label, h("input", { id: "a_" + key, type, autocomplete: auto, value: drafts["a_" + key] || "", required: true, maxLength: 100, oninput: (e) => (drafts["a_" + key] = e.target.value) }));
}
const val = (k) => (drafts["a_" + k] || "").trim();
const profileFields = () => [field("name", T("Full name", "পুরো নাম")), field("designation", T("Designation", "পদবি")), field("phone", T("Mobile number", "মোবাইল নম্বর"), "tel")];
const saveProfile = (uid, email) => store.set("users/" + uid, { name: val("name"), designation: val("designation"), phone: val("phone"), email, approved: false });
function authView() {
  const up = ui.auth === "up";
  const submit = async (e) => {
    e.preventDefault(); document.activeElement?.blur();
    const email = val("email"), pass = drafts.a_pass || "";
    try {
      if (!up) await store.signIn(email, pass);
      else {
        if (!val("name")) return toast(T("Enter your name.", "আপনার নাম লিখুন।"), true);
        const uid = await store.signUp(email, pass);
        await saveProfile(uid, email.toLowerCase());
      }
      delete drafts.a_pass;
    } catch (err) { toast(explain(err), true); }
  };
  return card(X.logoImg("logo big"), h("h2", {}, up ? T("New teacher account", "নতুন শিক্ষক অ্যাকাউন্ট") : T("Teacher sign in", "শিক্ষক সাইন ইন")),
    h("form", { onsubmit: submit }, up && profileFields(), field("email", T("Email", "ইমেইল"), "email", "email"),
      field("pass", T("Password", "পাসওয়ার্ড"), "password", up ? "new-password" : "current-password"),
      h("button", { type: "submit", className: "primary" }, up ? T("Create account", "অ্যাকাউন্ট খুলুন") : T("Sign in", "সাইন ইন"))),
    h("div", { className: "row" }, btn(up ? T("I have an account", "আমার অ্যাকাউন্ট আছে") : T("Create new account", "নতুন অ্যাকাউন্ট"), () => { ui.auth = up ? "in" : "up"; render(); }),
      !up && btn(T("Forgot password", "পাসওয়ার্ড ভুলে গেছি"), async () => {
        if (!val("email")) return toast(T("Type your email first.", "আগে ইমেইল লিখুন।"), true);
        try { await store.reset(val("email")); toast(T("If the account exists, a reset email has been sent.", "অ্যাকাউন্ট থাকলে রিসেট ইমেইল পাঠানো হয়েছে।")); } catch (e) { toast(explain(e), true); }
      })));
}
function profileView() {
  return card(h("h2", {}, T("Complete your profile", "প্রোফাইল পূরণ করুন")),
    h("form", { onsubmit: (e) => { e.preventDefault(); document.activeElement?.blur(); write(saveProfile(me.uid, me.email)); } }, profileFields(), h("button", { type: "submit", className: "primary" }, T("Save", "সংরক্ষণ"))),
    btn(T("Sign out", "সাইন আউট"), signOut));
}
const pendingView = () => card(h("h2", {}, T("Waiting for approval", "অনুমোদনের অপেক্ষায়")),
  h("p", {}, T("Ask the madrasah admin to approve your account.", "আপনার অ্যাকাউন্ট অনুমোদনের জন্য মাদ্রাসার অ্যাডমিনকে বলুন।")),
  h("p", { className: "muted" }, T("Your user ID (needed only to set up the first admin):", "আপনার ইউজার আইডি (শুধু প্রথম অ্যাডমিন তৈরির জন্য লাগবে):")),
  h("p", { className: "uid" }, me.uid), btn(T("Sign out", "সাইন আউট"), signOut));
async function signOut() { try { await store.signOut(); } finally { location.reload(); } }

// ---------- home ----------
function homeView() {
  const c = data.config || {};
  const cls = pick(classes(), "classId");
  const notices = [...data.notices].sort((a, b) => b.at - a.at);
  const noticeForm = (n) => openForm(T("Notice", "নোটিশ"), [
    { key: "title", label: T("Title", "শিরোনাম"), value: n?.title, required: true }, { key: "text", label: T("Message", "বিবরণ"), value: n?.text, area: true },
    { key: "titleEn", label: T("Title in English (optional)", "ইংরেজি শিরোনাম (ঐচ্ছিক)"), value: n?.titleEn }, { key: "textEn", label: T("Message in English (optional)", "ইংরেজি বিবরণ (ঐচ্ছিক)"), value: n?.textEn, area: true }],
    (v) => {
      if (n) return write(store.set("notices/" + n.id, v));
      const id = store.newId("notices");
      write(store.set("notices/" + id, { ...v, at: NOW, by: me.uid }), T("Notice published", "নোটিশ প্রকাশিত"));
      X.notify(teachers().map((u) => u.id), { type: "notice", source: id, title: v.title, text: v.text || v.title, link: "notice:" + id });
    },
    n && (() => write(store.del("notices/" + n.id), T("Deleted", "মুছে ফেলা হয়েছে"))));
  return [
    isAdmin && X.feeSummary && (() => { const f = X.feeSummary(); return card(h("h2", {}, T("Fees", "ফি")), f ? h("div", { className: "grid2" }, h("div", {}, h("small", { className: "muted" }, T("Collected this month", "এ মাসে আদায়")), h("p", { className: "big" }, f.money(f.collected))), h("div", {}, h("small", { className: "muted" }, T("Total outstanding", "মোট বকেয়া")), h("p", { className: "big" }, f.money(f.outstanding)))) : empty(T("Loading…", "লোড হচ্ছে…"))); })(),
    card(h("div", { className: "row" }, X.logoImg("logo big"), h("h2", {}, T("Madrasah details", "মাদ্রাসার তথ্য"))), h("dl", {},
      [[T("Name", "নাম"), X.orgName()], [T("Address", "ঠিকানা"), X.orgAddress()], [T("EIIN / code", "EIIN / কোড"), c.code], [T("Phone", "ফোন"), c.phone]]
        .map(([k, v]) => [h("dt", {}, k), h("dd", {}, v || "—")])),
      h("p", { className: "muted" }, `${T("Classes", "শ্রেণি")}: ${num(data.classes.length)} · ${T("Teachers", "শিক্ষক")}: ${num(teachers().length)}`)),
    card(h("h2", {}, T("Notices", "নোটিশ")), isAdmin && btn(T("Add notice", "নোটিশ যোগ করুন"), () => noticeForm(), "primary"),
      notices.length ? notices.map((n) => h("article", { className: ui.focusNotice === n.id ? "focus" : "" }, h("h3", {}, X.pickLang(n.titleEn, n.title) && (lang === "en" && n.titleEn ? n.titleEn : n.title)), h("p", { className: "pre" }, lang === "en" && n.textEn ? n.textEn : n.text),
        h("small", { className: "muted" }, new Date(n.at || Date.now()).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB")), isAdmin && btn(T("Edit", "সম্পাদনা"), () => noticeForm(n), "link")))
        : empty(T("No notices yet.", "এখনো কোনো নোটিশ নেই।"))),
    card(h("h2", {}, T("Timetable", "সাপ্তাহিক রুটিন")), btn(T("Open timetable", "রুটিন দেখুন"), () => go("routine"), "primary")),
    cls ? card(h("h2", {}, T("Class routine (notes)", "ক্লাস রুটিন (নোট)")), classPicker(),
      h("dl", {}, DAYS.map(([d, en, bn]) => [h("dt", {}, T(en, bn)), h("dd", { className: "pre" }, cls.routine?.[d] || "—")])),
      isAdmin && btn(T("Edit routine", "রুটিন সম্পাদনা"), () => openForm(`${T("Routine", "রুটিন")}: ${cls.name}`,
        DAYS.map(([d, en, bn]) => ({ key: d, label: T(en, bn), value: cls.routine?.[d], area: true, rows: 3 })),
        (v) => write(store.set("classes/" + cls.id, { routine: v }))))) : noClasses(),
  ];
}

// ---------- students and teachers ----------
function peopleView() {
  if (ui.report === "students" && isAdmin) return X.studentExportView();
  const seg = h("div", { className: "seg" }, [["students", T("Students", "শিক্ষার্থী")], ["teachers", T("Teachers", "শিক্ষক")]]
    .map(([id, t]) => h("button", { type: "button", "aria-pressed": String(ui.sub === id), onclick: () => { ui.sub = id; render(); } }, t)));
  if (ui.sub === "teachers") return [seg, card(teachers().map((u) => h("div", { className: "item" }, h("strong", {}, u.name), h("span", { className: "muted" }, u.designation || ""),
    h("span", {}, u.phone ? h("a", { href: "tel:" + latin(u.phone).replace(/[^\d+]/g, "") }, u.phone) : ""), h("span", { className: "muted" }, u.email || ""))))];
  const cls = pick(classes(), "classId");
  if (!cls) return [seg, noClasses()];
  const list = need("students", { where: [["classId", cls.id]] });
  // Section choices for one class. Old free-text sections that are not in the list yet stay selectable (marked "old").
  const secOptions = (classId, st) => {
    const secs = sectionsOf(classId), o = [["", T("No section", "শাখা নেই")], ...secs.map((x) => [x.id, x.name])];
    if (st && st.classId === classId && st.section && !secs.some((x) => x.id === st.sectionId)) {
      const same = secs.find((x) => x.name.toLowerCase() === String(st.section).toLowerCase());
      if (!same) o.push(["legacy:" + st.section, `${st.section} (${T("old", "পুরোনো")})`]);
    }
    return o;
  };
  const secValue = (st) => (st ? (st.sectionId && sectionsOf(st.classId).some((x) => x.id === st.sectionId) ? st.sectionId
    : sectionsOf(st.classId).find((x) => x.name.toLowerCase() === String(st.section || "").toLowerCase())?.id || (st.section ? "legacy:" + st.section : "")) : "");
  const form = (s) => openForm(T("Student", "শিক্ষার্থী"), [
    { key: "classId", label: T("Class", "শ্রেণি"), value: s?.classId || cls.id, options: classes().map((c) => [c.id, c.name]),
      onchange: (cid, inputs) => { const sel = inputs.section, keep = sel.value; sel.replaceChildren(...secOptions(cid, s).map(([v, t]) => h("option", { value: v }, t))); sel.value = [...sel.options].some((o) => o.value === keep) ? keep : ""; } },
    { key: "section", label: T("Section (optional)", "শাখা (ঐচ্ছিক)"), value: secValue(s ? s : { classId: cls.id }), options: secOptions(s?.classId || cls.id, s) },
    { key: "roll", label: T("Roll", "রোল"), value: s?.roll, mode: "numeric", required: true },
    { key: "name", label: T("Name", "নাম"), value: s?.name, required: true },
    { key: "studentId", label: T("Student ID", "শিক্ষার্থী আইডি"), value: s?.studentId },
    { key: "fatherName", label: T("Father's name", "পিতার নাম"), value: s?.fatherName },
    { key: "admissionDate", label: T("Admission date", "ভর্তির তারিখ"), value: s?.admissionDate, type: "date" },
    { key: "guardian", label: T("Guardian", "অভিভাবক"), value: s?.guardian },
    { key: "phone", label: T("Guardian mobile", "অভিভাবকের মোবাইল"), value: s?.phone, type: "tel" },
    { key: "address", label: T("Address", "ঠিকানা"), value: s?.address }],
    (v) => {
      const roll = Number(latin(v.roll));
      if (!Number.isInteger(roll) || roll < 1) return T("Enter the roll as a number.", "রোল সংখ্যায় লিখুন।");
      let section = "", sectionId = null;
      if (v.section.startsWith("legacy:")) section = v.section.slice(7);
      else if (v.section) {
        const sec = sectionsOf(v.classId).find((x) => x.id === v.section);
        if (!sec) return T("Choose a section of the selected class.", "নির্বাচিত শ্রেণির একটি শাখা বেছে নিন।");
        section = sec.name; sectionId = sec.id;
      }
      if (v.classId === cls.id && list?.some((x) => x.roll === roll && x.id !== s?.id && (x.section || "") === section)) return T("That roll is already used in this class and section.", "এই শ্রেণি ও শাখায় রোল আগেই ব্যবহার হয়েছে।");
      if (v.admissionDate && !/^\d{4}-\d{2}-\d{2}$/.test(v.admissionDate)) return T("Check the admission date.", "ভর্তির তারিখ যাচাই করুন।");
      const { section: _drop, ...rest } = v;
      const doc = { ...rest, section, roll };
      if (s) doc.sectionId = sectionId || DEL; else if (sectionId) doc.sectionId = sectionId;
      write(s ? store.set("students/" + s.id, doc) : store.add("students", doc));
    }, s && (() => write(store.del("students/" + s.id), T("Deleted", "মুছে ফেলা হয়েছে"))));
  const secs = sectionsOf(cls.id);
  if (ui.secFilter && !secs.some((x) => x.id === ui.secFilter)) ui.secFilter = "";
  const shown = list && (ui.secFilter ? list.filter((x) => x.sectionId === ui.secFilter) : list);
  return [seg, card(h("div", { className: "grid2" }, classPicker(), secs.length ? picker("secPick", T("Section", "শাখা"), ui.secFilter || "", [["", T("All sections", "সব শাখা")], ...secs.map((x) => [x.id, x.name])], (v) => (ui.secFilter = v)) : null),
    isAdmin && h("div", { className: "row" }, btn(T("Add student", "শিক্ষার্থী যোগ করুন"), () => form(), "primary"), btn(T("Export list (PDF / Excel)", "তালিকা এক্সপোর্ট (PDF / Excel)"), () => { ui.report = "students"; render(); })),
    list == null ? empty(T("Loading…", "লোড হচ্ছে…")) : !list.length ? empty(T("No students in this class.", "এই শ্রেণিতে কোনো শিক্ষার্থী নেই।")) :
      [empty(`${T("Total", "মোট")}: ${num(shown.length)}`), [...shown].sort((a, b) => (a.section || "").localeCompare(b.section || "") || a.roll - b.roll).map((s) => h("div", { className: "item" },
        h("strong", {}, `${num(s.roll)}. ${s.name}`), h("span", { className: "muted" }, [`${T("Class", "শ্রেণি")} ${cls.name}`, s.section && `${T("Section", "শাখা")} ${s.section}`, s.fatherName || s.guardian, s.address].filter(Boolean).join(" · ")),
        h("span", {}, s.phone ? h("a", { href: "tel:" + latin(s.phone).replace(/[^\d+]/g, "") }, s.phone) : ""), isAdmin && btn(T("Edit", "সম্পাদনা"), () => form(s), "link")))])];
}

// ---------- attendance ----------
const todayStr = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function attendanceView() {
  const mine = attClasses();
  if (!classes().length) return noClasses();
  if (!mine.length) return card(h("h2", {}, T("Attendance", "হাজিরা")), empty(T("No classes are assigned to you for attendance. Ask the admin to assign your classes.", "হাজিরার জন্য আপনাকে কোনো শ্রেণি দেওয়া হয়নি। অ্যাডমিনকে শ্রেণি নির্ধারণ করতে বলুন।")));
  const cls = pick(mine, "attClassId");
  ui.date ||= todayStr();
  const students = need("students", { where: [["classId", cls.id]] });
  const monthDocs = need("attendance", { where: [["classId", cls.id], ["month", ui.date.slice(0, 7)]] });
  // Attendance is taken per section. Students without a section (or a class with no sections) form one group, saved the old way as classId_date.
  const secs = sectionsOf(cls.id), groups = [];
  if (students) {
    secs.forEach((x) => groups.push({ id: x.id, name: x.name, list: students.filter((st) => st.sectionId === x.id) }));
    const rest = students.filter((st) => !st.sectionId || !secs.some((x) => x.id === st.sectionId));
    if (rest.length || !secs.length) groups.push({ id: "", name: secs.length ? T("No section", "শাখা নেই") : T("Whole class", "পুরো শ্রেণি"), list: rest });
  }
  const grp = (ui.attSec != null && groups.find((g) => g.id === ui.attSec)) || groups[0];
  if (grp) ui.attSec = grp.id;
  const head = card(h("div", { className: "grid2" }, picker("attClass", T("Class", "শ্রেণি"), cls.id, mine.map((c) => [c.id, c.name]), (v) => { ui.attClassId = v; ui.attSec = null; }),
    groups.length > 1 || secs.length ? picker("attSec", T("Section", "শাখা"), grp?.id ?? "", groups.map((g) => [g.id, `${g.name} (${num(g.list.length)})`]), (v) => (ui.attSec = v)) : null,
    h("label", {}, T("Date", "তারিখ"), h("input", { id: "datePick", type: "date", value: ui.date, max: todayStr(), onchange: (e) => { ui.date = e.target.value || todayStr(); e.target.blur(); render(); } }))));
  if (students == null || monthDocs == null) return [head, card(empty(T("Loading…", "লোড হচ্ছে…")))];
  if (!students.length || !grp) return [head, card(empty(T("No students in this class.", "এই শ্রেণিতে কোনো শিক্ষার্থী নেই।")))];
  if (!grp.list.length) return [head, card(empty(T("No students in this section.", "এই শাখায় কোনো শিক্ষার্থী নেই।")))];
  const saved = monthDocs.find((d) => d.date === ui.date && (grp.id ? d.sectionId === grp.id : !d.sectionId));
  const earlier = !saved && grp.id ? monthDocs.find((d) => d.date === ui.date && !d.sectionId) : null;   // an older whole-class record
  const key = `att|${cls.id}|${grp.id}|${ui.date}`;
  const draft = drafts[key] || {};
  const sorted = [...grp.list].sort((a, b) => a.roll - b.roll);
  const status = (st) => draft[st.id] || saved?.status?.[st.id] || earlier?.status?.[st.id] || "p";
  const opts = [["p", T("Present", "উপস্থিত")], ["a", T("Absent", "অনুপস্থিত")], ["l", T("Leave", "ছুটি")]];
  // one status per student per day: section records win over an older whole-class record
  const days = {};
  monthDocs.filter((d) => !d.sectionId).forEach((d) => (days[d.date] = { ...d.status }));
  monthDocs.filter((d) => d.sectionId).forEach((d) => (days[d.date] = { ...(days[d.date] || {}), ...d.status }));
  const recorded = Object.values(days).filter((d) => grp.list.some((st) => d[st.id])).length;
  return [head,
    card(h("p", { className: "muted" }, `${cls.name}${grp.id ? " · " + grp.name : ""} · ` + (saved ? `${T("Saved by", "জমা দিয়েছেন")} ${userName(saved.by)}` : earlier ? T("Showing the earlier whole-class record. Save to keep it for this section.", "আগের পুরো শ্রেণির হাজিরা দেখানো হচ্ছে। এই শাখার জন্য রাখতে জমা দিন।") : T("Not saved yet for this date.", "এই তারিখের হাজিরা এখনো জমা হয়নি।"))),
      sorted.map((st) => h("div", { className: "att" }, h("span", {}, `${num(st.roll)}. ${st.name}`), h("div", { className: "seg" }, opts.map(([v, t]) =>
        h("button", { type: "button", className: v, "aria-pressed": String(status(st) === v), onclick: () => { (drafts[key] ||= {})[st.id] = v; render(); } }, t))))),
      btn(T("Save attendance", "হাজিরা জমা দিন"), () => {
        if (!attClasses().some((c) => c.id === cls.id)) return toast(T("You are not assigned to this class.", "এই শ্রেণির জন্য আপনাকে দেওয়া হয়নি।"), true);
        const all = Object.fromEntries(sorted.map((st) => [st.id, status(st)]));
        const typed = drafts[key];
        delete drafts[key];
        const path = grp.id ? `attendance/${cls.id}_${grp.id}_${ui.date}` : `attendance/${cls.id}_${ui.date}`;
        const doc = { classId: cls.id, date: ui.date, month: ui.date.slice(0, 7), status: all, by: me.uid };
        if (grp.id) doc.sectionId = grp.id;
        const saving = store.set(path, doc);
        saving.catch(() => { drafts[key] = { ...typed, ...drafts[key] }; schedule(); });
        write(saving);
      }, "primary")),
    card(h("h2", {}, T("This month's absences", "এ মাসের অনুপস্থিতি")), empty(`${T("Days recorded", "হাজিরার দিন")}: ${num(recorded)}`),
      table([T("Roll", "রোল"), T("Name", "নাম"), T("Absent", "অনুপস্থিত"), T("Leave", "ছুটি")], sorted.map((st) =>
        [num(st.roll), st.name, num(Object.values(days).filter((d) => d[st.id] === "a").length), num(Object.values(days).filter((d) => d[st.id] === "l").length)])))];
}
function table(head, rows) {
  return h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((x) => h("td", {}, x)))))));
}

// ---------- marks and results ----------
function marksView() {
  const cls = pick(classes(), "classId"), exam = pick(exams(), "examId");
  if (!cls) return noClasses();
  if (!exam) return card(empty(T("No exams yet. The admin can add one under Manage.", "এখনো কোনো পরীক্ষা নেই। অ্যাডমিন ‘পরিচালনা’ থেকে যোগ করবেন।")));
  const students = need("students", { where: [["classId", cls.id]] });
  const docs = need("marks", { where: [["examId", exam.id], ["classId", cls.id]] });
  const subjects = subjectsOf(cls);
  const seg = h("div", { className: "seg" }, [["entry", T("Enter marks", "নম্বর দিন")], ["result", T("Results", "ফলাফল")]]
    .map(([id, t]) => h("button", { type: "button", "aria-pressed": String(ui.marksMode === id), onclick: () => { ui.marksMode = id; ui.sheet = null; render(); } }, t)));
  const head = card(h("div", { className: "grid2" }, picker("examPick", T("Exam", "পরীক্ষা"), ui.examId, exams().map((e) => [e.id, `${e.name} ${num(e.year)}`]), (v) => (ui.examId = v)), classPicker()));
  if (students == null || docs == null) return [seg, head, card(empty(T("Loading…", "লোড হচ্ছে…")))];
  if (!students.length || !subjects.length) return [seg, head, card(empty(T("Add students and subjects for this class first.", "আগে এই শ্রেণির শিক্ষার্থী ও বিষয় যোগ করুন।")))];
  const sorted = [...students].sort((a, b) => a.roll - b.roll);
  const marks = Object.fromEntries(docs.map((d) => [d.subjectId, d.marks || {}]));
  if (ui.marksMode === "result") return resultView(seg, head, cls, exam, subjects, sorted, marks);

  const mine = subjects.filter((s) => isAdmin || s.teacher === me.uid);
  if (!mine.length) return [seg, head, card(empty(T("No subject in this class is assigned to you. The admin assigns subjects under Manage.", "এই শ্রেণির কোনো বিষয় আপনাকে দেওয়া হয়নি। অ্যাডমিন ‘পরিচালনা’ থেকে বিষয় দেবেন।")))];
  const sub = pick(mine, "subjectId");
  const key = `mk|${exam.id}|${cls.id}|${sub.id}`;
  const saved = marks[sub.id] || {};
  const shown = (s) => drafts[key]?.[s.id] ?? (saved[s.id] ?? "");
  const save = () => {
    const changes = {}; const bad = [];
    for (const [sid, raw] of Object.entries(drafts[key] || {})) {
      const t = latin(raw);
      if (t === "") changes[sid] = DEL;
      else if (/^(a|অ)$/i.test(t)) changes[sid] = "A";
      else if (/^\d+(\.\d+)?$/.test(t) && Number(t) <= sub.full) changes[sid] = Number(t);
      else bad.push(sorted.find((s) => s.id === sid)?.roll);
    }
    if (bad.length) return toast(`${T("Check the marks for roll", "এই রোলের নম্বর যাচাই করুন")}: ${bad.map(num).join(", ")}`, true);
    if (!Object.keys(changes).length) return toast(T("Nothing has changed.", "কোনো পরিবর্তন নেই।"));
    const typed = drafts[key];
    delete drafts[key];
    const saving = store.set(`marks/${exam.id}_${cls.id}_${sub.id}`, { examId: exam.id, classId: cls.id, subjectId: sub.id, marks: changes, by: me.uid });
    saving.catch(() => { drafts[key] = { ...typed, ...drafts[key] }; schedule(); });   // keep what was typed if the save is refused
    write(saving);
    render();
  };
  return [seg, head, card(picker("subPick", T("Subject", "বিষয়"), ui.subjectId, mine.map((s) => [s.id, s.name]), (v) => (ui.subjectId = v)),
    empty(`${T("Full marks", "পূর্ণমান")} ${num(sub.full)}. ${T("Type A for absent.", "অনুপস্থিত হলে A লিখুন।")}`),
    exam.locked && h("p", { className: "error" }, T("This exam is locked. Marks cannot be changed.", "এই পরীক্ষা লক করা। নম্বর বদলানো যাবে না।")),
    sorted.map((s) => h("label", { className: "mark" }, h("span", {}, `${num(s.roll)}. ${s.name}`),
      h("input", { id: "m_" + s.id, inputMode: "text", autocomplete: "off", maxLength: 6, value: String(shown(s)), disabled: exam.locked, oninput: (e) => ((drafts[key] ||= {})[s.id] = e.target.value) }))),
    !exam.locked && btn(T("Save marks", "নম্বর জমা দিন"), save, "primary"))];
}
const statusText = (r) => r.status === "pass" ? T("Passed", "উত্তীর্ণ") : r.status === "fail" ? T("Failed", "অকৃতকার্য") : T("Incomplete", "অসম্পূর্ণ");
const cell = (m) => (m === null ? "—" : m === "A" ? "A" : num(m));
const dash = (v) => (v === null ? "—" : num(v));
function resultView(seg, head, cls, exam, subjects, sorted, marks) {
  const rows = results(sorted, subjects, marks);
  const sheet = rows.find((r) => r.student.id === ui.sheet);
  if (sheet) {
    return [h("div", { className: "row noprint" }, btn(T("Back", "ফিরে যান"), () => { ui.sheet = null; render(); }), btn(T("Print / save PDF", "প্রিন্ট / PDF"), () => window.print(), "primary")),
      h("section", { className: "card sheet" }, X.letterhead(), h("h3", {}, `${exam.name} ${num(exam.year)}: ${T("Result sheet", "ফলাফল পত্র")}`),
        h("p", {}, `${T("Name", "নাম")}: ${sheet.student.name}`), h("p", {}, `${T("Class", "শ্রেণি")}: ${cls.name} · ${T("Roll", "রোল")}: ${num(sheet.student.roll)}`),
        table([T("Subject", "বিষয়"), T("Full", "পূর্ণমান"), T("Marks", "প্রাপ্ত"), T("Grade", "গ্রেড"), T("Point", "পয়েন্ট")],
          sheet.cells.map((c) => [c.subject.name, num(c.subject.full), cell(c.mark), c.grade || "—", c.point === undefined ? "—" : num(c.point.toFixed(2))])),
        h("dl", {}, [[T("Total", "মোট"), num(sheet.total)], ["GPA", sheet.gpa === null ? "—" : num(sheet.gpa.toFixed(2))], [T("Grade", "গ্রেড"), sheet.grade || "—"], [T("Result", "ফলাফল"), statusText(sheet)], [T("Merit position", "মেধাস্থান"), dash(sheet.position)]]
          .map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
        h("div", { className: "signs" }, h("span", {}, T("Class teacher", "শ্রেণি শিক্ষক")), h("span", {}, T("Principal / Superintendent", "অধ্যক্ষ / সুপার"))))];
  }
  const passed = rows.filter((r) => r.status === "pass").length, incomplete = rows.filter((r) => r.status === "incomplete").length;
  return [seg, head, card(h("p", {}, `${T("Passed", "উত্তীর্ণ")} ${num(passed)} / ${num(rows.length)}`),
    incomplete > 0 && h("p", { className: "error" }, `${T("Students with missing marks", "নম্বর বাকি আছে এমন শিক্ষার্থী")}: ${num(incomplete)}. ${T("Positions may change.", "মেধাস্থান বদলাতে পারে।")}`),
    empty(T("Tap a name for the result sheet.", "ফলাফল পত্র দেখতে নামে চাপ দিন।")),
    table([T("Position", "মেধাস্থান"), T("Roll", "রোল"), T("Name", "নাম"), ...subjects.map((s) => s.name), T("Total", "মোট"), "GPA", T("Grade", "গ্রেড")],
      [...rows].sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.student.roll - b.student.roll).map((r) =>
        [dash(r.position), num(r.student.roll), btn(r.student.name, () => { ui.sheet = r.student.id; render(); window.scrollTo(0, 0); }, "link"), ...r.cells.map((c) => cell(c.mark)), num(r.total), r.gpa === null ? "—" : num(r.gpa.toFixed(2)), r.grade || statusText(r)])),
    btn(T("Download CSV", "CSV ডাউনলোড"), () => {
      const q = (v) => { v = String(v ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      const lines = [["Position", "Roll", "Name", ...subjects.map((s) => s.name), "Total", "GPA", "Grade", "Result"],
        ...rows.map((r) => [r.position, r.student.roll, r.student.name, ...r.cells.map((c) => c.mark), r.total, r.gpa, r.grade, r.status])].map((l) => l.map(q).join(","));
      const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" })), download: `result-${cls.name}-${exam.name}.csv` });
      document.body.append(a); a.click(); a.remove();
    }))];
}

// ---------- chat ----------
const chatId = (other) => (other === "group" ? "group" : [me.uid, other].sort().join("__"));
const time = (t) => new Date(t || Date.now()).toLocaleString(lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function bubbles(list) {
  if (list == null) return [empty(T("Loading…", "লোড হচ্ছে…"))];
  if (!list.length) return [empty(T("No messages yet.", "এখনো কোনো বার্তা নেই।"))];
  return [...list].sort((a, b) => a.at - b.at).map((m) => h("div", { className: "msg" + (m.from === me.uid ? " mine" : "") },
    ui.chat === "group" && m.from !== me.uid && h("b", {}, userName(m.from)), h("span", { className: "pre" }, m.text),
    h("small", {}, time(m.at) + (m.pending ? " · " + T("sending", "পাঠানো হচ্ছে") : "")),
    (m.from === me.uid || (isAdmin && ui.chat === "group")) && btn(T("Delete", "মুছুন"), (e) => {
      if (e.target.dataset.armed) return write(store.del(`chats/${chatId(ui.chat)}/messages/${m.id}`), T("Deleted", "মুছে ফেলা হয়েছে"));
      e.target.dataset.armed = "1"; e.target.textContent = T("Tap again", "আবার চাপুন");
    }, "link")));
}
function updateChat() {
  const box = $("#messages"); if (!box) return;
  X.markRead(X.visibleNotifs().filter((n) => n.link === "chat:" + ui.chat));
  const list = need(`chats/${chatId(ui.chat)}/messages`, { latest: 100 });
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.replaceChildren(...bubbles(list));
  if (atEnd) box.scrollTop = box.scrollHeight;
}
function chatView() {
  if (!ui.chat) {
    const row = (id, name, note) => h("button", { type: "button", className: "chatrow", onclick: () => { ui.chat = id; render(); } }, h("strong", {}, name, X.unreadForChat(id) ? h("span", { className: "badge" }, num(X.unreadForChat(id))) : null), h("span", { className: "muted" }, note));
    return card(row("group", T("All teachers", "সকল শিক্ষক"), T("Group chat", "গ্রুপ চ্যাট")), teachers().filter((u) => u.id !== me.uid).map((u) => row(u.id, u.name, u.designation || "")));
  }
  const list = need(`chats/${chatId(ui.chat)}/messages`, { latest: 100 });
  X.markRead(X.visibleNotifs().filter((n) => n.link === "chat:" + ui.chat));
  const key = "chat|" + ui.chat;
  const box = h("div", { id: "messages" }, bubbles(list));
  setTimeout(() => (box.scrollTop = box.scrollHeight), 0);
  return card(h("div", { className: "row" }, btn(T("Back", "ফিরে যান"), () => { ui.chat = null; render(); }), h("h2", {}, ui.chat === "group" ? T("All teachers", "সকল শিক্ষক") : userName(ui.chat))), box,
    h("form", { className: "send", onsubmit: (e) => {
      e.preventDefault(); const input = $("#chatInput"), text = input.value.trim(); if (!text) return;
      input.value = ""; delete drafts[key];
      const path = `chats/${chatId(ui.chat)}/messages`, mid = store.newId(path), group = ui.chat === "group";
      store.set(`${path}/${mid}`, { from: me.uid, text, at: NOW }).catch((err) => toast(explain(err), true));
      X.notify(group ? teachers().map((u) => u.id) : [ui.chat], { type: group ? "group" : "msg", source: mid, title: group ? `${profile?.name || ""} · ${T("Group", "গ্রুপ")}` : profile?.name || "", text, link: "chat:" + (group ? "group" : me.uid) });
      setTimeout(() => { updateChat(); const b = $("#messages"); if (b) b.scrollTop = b.scrollHeight; }, 50);
    } }, h("input", { id: "chatInput", maxLength: 1000, autocomplete: "off", placeholder: T("Write a message", "বার্তা লিখুন"), value: drafts[key] || "", oninput: (e) => (drafts[key] = e.target.value) }),
      h("button", { type: "submit", className: "primary" }, T("Send", "পাঠান"))));
}

// ---------- manage ----------
function manageView() {
  const account = card(h("h2", {}, T("My account", "আমার অ্যাকাউন্ট")), h("p", {}, `${profile?.name || ""} · ${profile?.designation || ""}`),
    h("div", { className: "row" }, btn(T("Edit profile", "প্রোফাইল সম্পাদনা"), () => openForm(T("My profile", "আমার প্রোফাইল"), [
      { key: "name", label: T("Full name", "পুরো নাম"), value: profile.name, required: true }, { key: "designation", label: T("Designation", "পদবি"), value: profile.designation }, { key: "phone", label: T("Mobile number", "মোবাইল নম্বর"), value: profile.phone, type: "tel" }],
      (v) => write(store.set("users/" + me.uid, v)))), btn(T("Sign out", "সাইন আউট"), signOut)));
  if (!isAdmin) return [account, X.prefsCard()];
  const waiting = data.users.filter((u) => !u.approved);
  const subjectForm = (c, s) => openForm(`${c.name}: ${T("Subject", "বিষয়")}`, [
    { key: "name", label: T("Subject name", "বিষয়ের নাম"), value: s?.name, required: true },
    { key: "full", label: T("Full marks", "পূর্ণমান"), value: s?.full ?? 100, mode: "numeric", required: true },
    { key: "teacher", label: T("Teacher who enters marks", "যে শিক্ষক নম্বর দেবেন"), value: s?.teacher || "", options: [["", T("Admin only", "শুধু অ্যাডমিন")], ...teachers().map((u) => [u.id, u.name])] }],
    (v) => {
      const full = Number(latin(v.full));
      if (!(full > 0 && full <= 1000)) return T("Full marks must be between 1 and 1000.", "পূর্ণমান ১ থেকে ১০০০ এর মধ্যে দিন।");
      const id = s?.id || "s" + Date.now().toString(36);
      write(store.set("classes/" + c.id, { subjects: { [id]: { name: v.name, full, teacher: v.teacher } } }));
    }, s && (() => write(store.set("classes/" + c.id, { subjects: { [s.id]: DEL } }), T("Deleted", "মুছে ফেলা হয়েছে"))));
  const classForm = (c) => openForm(T("Class", "শ্রেণি"), [{ key: "name", label: T("Class name", "শ্রেণির নাম"), value: c?.name, required: true }],
    (v) => write(c ? store.set("classes/" + c.id, v) : store.add("classes", { ...v, subjects: {}, routine: {} })),
    c && (() => {
      const list = viewSubs.get("students" + JSON.stringify({ where: [["classId", c.id]] }))?.docs;
      if (!list || list.length) return T("Move or delete this class's students first.", "আগে এই শ্রেণির শিক্ষার্থীদের সরান বা মুছুন।");
      write(store.del("classes/" + c.id), T("Deleted", "মুছে ফেলা হয়েছে"));
    }));
  // ----- sections: always inside one class; the same name may exist in different classes -----
  const classStudents = (cid) => viewSubs.get("students" + JSON.stringify({ where: [["classId", cid]] }))?.docs;
  const sectionForm = (c, sec) => openForm(`${c.name}: ${T("Section", "শাখা")}`, [{ key: "name", label: T("Section name", "শাখার নাম"), value: sec?.name, required: true }],
    (v) => {
      const name = v.name.replace(/\s+/g, " ");
      if (name.length > 30) return T("Use a shorter name (up to 30 characters).", "ছোট নাম দিন (সর্বোচ্চ ৩০ অক্ষর)।");
      if (sectionsOf(c.id).some((x) => x.id !== sec?.id && x.name.toLowerCase() === name.toLowerCase())) return T("This class already has a section with that name.", "এই শ্রেণিতে ঐ নামের শাখা আগেই আছে।");
      if (!sec) return write(store.set("sections/" + store.newId("sections"), { classId: c.id, name }), T("Section added", "শাখা যোগ হয়েছে"));
      write(store.set("sections/" + sec.id, { name }));
      // students keep the section name too, so it is renamed there as well
      (classStudents(c.id) || []).filter((st) => st.sectionId === sec.id && st.section !== name).forEach((st) => store.set("students/" + st.id, { section: name }).catch(() => {}));
    },
    sec && (() => {
      const list = classStudents(c.id);
      if (!list) return T("Please wait a moment and try again.", "একটু অপেক্ষা করে আবার চেষ্টা করুন।");
      if (list.some((st) => st.sectionId === sec.id)) return T("Move this section's students to another section first.", "আগে এই শাখার শিক্ষার্থীদের অন্য শাখায় সরান।");
      write(store.del("sections/" + sec.id), T("Deleted", "মুছে ফেলা হয়েছে"));
    }));
  const importSections = (e) => {
    if (!e.target.dataset.armed) { e.target.dataset.armed = "1"; e.target.textContent = T("Tap again to create", "তৈরি করতে আবার চাপুন"); return; }
    let made = 0, linked = 0;
    for (const c of classes()) {
      const list = classStudents(c.id) || [], have = sectionsOf(c.id);
      for (const name of [...new Set(list.filter((st) => !st.sectionId && String(st.section || "").trim()).map((st) => st.section.trim()))]) {
        let sec = have.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!sec) { sec = { id: store.newId("sections"), classId: c.id, name }; have.push(sec); made++; store.set("sections/" + sec.id, { classId: c.id, name }).catch(() => {}); }
        list.filter((st) => !st.sectionId && String(st.section || "").trim().toLowerCase() === name.toLowerCase()).forEach((st) => { linked++; store.set("students/" + st.id, { sectionId: sec.id, section: sec.name }).catch(() => {}); });
      }
    }
    toast(made || linked ? `${T("Sections created", "শাখা তৈরি")}: ${num(made)} · ${T("Students linked", "শিক্ষার্থী যুক্ত")}: ${num(linked)}` : T("Nothing to create. Every student's section is already linked.", "তৈরি করার কিছু নেই। সব শিক্ষার্থীর শাখা যুক্ত আছে।"));
    e.target.dataset.armed = ""; e.target.textContent = T("Create sections from students' current sections", "শিক্ষার্থীদের বর্তমান শাখা থেকে শাখা তৈরি");
  };
  const assignForm = (u) => openForm(`${u.name}: ${T("Attendance classes", "হাজিরার শ্রেণি")}`, [
    { key: "classes", label: T("This teacher may take attendance for", "এই শিক্ষক যে শ্রেণির হাজিরা নিতে পারবেন"), value: u.attendanceClasses || [], checks: classes().map((c) => [c.id, c.name]) }],
    (v) => write(store.set("users/" + u.id, { attendanceClasses: v.classes }), T("Saved", "সংরক্ষণ হয়েছে")));
  const examForm = (x) => openForm(T("Exam", "পরীক্ষা"), [
    { key: "name", label: T("Exam name", "পরীক্ষার নাম"), value: x?.name, required: true }, { key: "year", label: T("Year", "সাল"), value: x?.year || String(new Date().getFullYear()), mode: "numeric", required: true },
    { key: "locked", label: T("Marks entry", "নম্বর প্রদান"), value: x?.locked ? "yes" : "no", options: [["no", T("Open", "খোলা")], ["yes", T("Locked", "লক")]] }],
    (v) => { const doc = { name: v.name, year: latin(v.year), locked: v.locked === "yes" }; write(x ? store.set("exams/" + x.id, doc) : store.add("exams", doc)); },
    x && (() => write(store.del("exams/" + x.id), T("Deleted", "মুছে ফেলা হয়েছে"))));
  return [
    card(h("h2", {}, T("Waiting for approval", "অনুমোদনের অপেক্ষায়")), waiting.length ? waiting.map((u) => h("div", { className: "item" }, h("strong", {}, u.name), h("span", { className: "muted" }, [u.designation, u.phone, u.email].filter(Boolean).join(" · ")),
      h("div", { className: "row" }, btn(T("Approve", "অনুমোদন"), () => write(store.set("users/" + u.id, { approved: true })), "primary"), btn(T("Reject", "বাতিল"), () => write(store.del("users/" + u.id), T("Rejected", "বাতিল হয়েছে")))))) : empty(T("No one is waiting.", "কেউ অপেক্ষায় নেই।"))),
    card(h("h2", {}, T("Madrasah details", "মাদ্রাসার তথ্য")), btn(T("Edit details", "তথ্য সম্পাদনা"), () => openForm(T("Madrasah details", "মাদ্রাসার তথ্য"),
      [["nameBn", T("Madrasah name (Bengali)", "মাদরাসার নাম (বাংলা)"), data.config?.nameBn], ["nameEn", T("Madrasah name (English)", "মাদরাসার নাম (ইংরেজি)"), data.config?.nameEn ?? data.config?.name],
        ["addressBn", T("Address (Bengali)", "ঠিকানা (বাংলা)"), data.config?.addressBn], ["addressEn", T("Address (English)", "ঠিকানা (ইংরেজি)"), data.config?.addressEn ?? data.config?.address],
        ["code", T("EIIN / code", "EIIN / কোড"), data.config?.code], ["phone", T("Phone", "ফোন"), data.config?.phone]].map(([key, label, value]) => ({ key, label, value })),
      // name and address stay in sync so the older version of the app keeps working
      (v) => write(store.set("config/madrasah", { ...v, name: v.nameEn || v.nameBn, address: v.addressEn || v.addressBn }))))),
    X.logoForm(), X.backupCard(),
    card(h("h2", {}, T("Classes and subjects", "শ্রেণি ও বিষয়")), btn(T("Add class", "শ্রেণি যোগ করুন"), () => classForm(), "primary"),
      classes().map((c) => { need("students", { where: [["classId", c.id]] }); return h("details", { open: !!drafts["open" + c.id], ontoggle: (e) => (drafts["open" + c.id] = e.target.open) }, h("summary", {}, c.name),
        subjectsOf(c).map((s) => h("div", { className: "line" }, h("span", {}, `${s.name} (${num(s.full)}) · ${s.teacher ? userName(s.teacher) : T("Admin only", "শুধু অ্যাডমিন")}`), btn(T("Edit", "সম্পাদনা"), () => subjectForm(c, s), "link"))),
        h("div", { className: "row" }, btn(T("Add subject", "বিষয় যোগ করুন"), () => subjectForm(c)), btn(T("Edit class", "শ্রেণি সম্পাদনা"), () => classForm(c)))); })),
    card(h("h2", {}, T("Sections", "শাখা")), empty(T("Create the sections of each class here. They appear in the student form, attendance and lists.", "প্রতিটি শ্রেণির শাখা এখানে তৈরি করুন। শিক্ষার্থীর ফর্ম, হাজিরা ও তালিকায় এগুলো দেখা যাবে।")),
      btn(T("Create sections from students' current sections", "শিক্ষার্থীদের বর্তমান শাখা থেকে শাখা তৈরি"), importSections),
      classes().map((c) => { need("students", { where: [["classId", c.id]] }); const secs = sectionsOf(c.id); const list = classStudents(c.id) || [];
        return h("details", { open: !!drafts["secopen" + c.id], ontoggle: (e) => (drafts["secopen" + c.id] = e.target.open) }, h("summary", {}, `${c.name} (${num(secs.length)})`),
          secs.length ? secs.map((x) => h("div", { className: "line" }, h("span", {}, `${x.name} · ${num(list.filter((st) => st.sectionId === x.id).length)} ${T("students", "জন")}`), btn(T("Edit", "সম্পাদনা"), () => sectionForm(c, x), "link"))) : empty(T("No sections yet.", "এখনো কোনো শাখা নেই।")),
          btn(T("Add section", "শাখা যোগ করুন"), () => sectionForm(c))); })),
    card(h("h2", {}, T("Exams", "পরীক্ষা")), btn(T("Add exam", "পরীক্ষা যোগ করুন"), () => examForm(), "primary"),
      exams().map((x) => h("div", { className: "line" }, h("span", {}, `${x.name} ${num(x.year)}${x.locked ? " · " + T("Locked", "লক") : ""}`), btn(T("Edit", "সম্পাদনা"), () => examForm(x), "link")))),
    card(h("h2", {}, T("Teachers", "শিক্ষক")), empty(T("Choose which classes each teacher may take attendance for. Teachers with no class cannot take attendance.", "প্রতিটি শিক্ষক কোন কোন শ্রেণির হাজিরা নিতে পারবেন তা ঠিক করুন। কোনো শ্রেণি না থাকলে হাজিরা নেওয়া যাবে না।")),
      teachers().filter((u) => u.id !== me.uid).map((u) => h("div", { className: "item" }, h("strong", {}, u.name),
        h("span", { className: "muted" }, `${T("Attendance", "হাজিরা")}: ` + ((u.attendanceClasses || []).map((id) => classes().find((c) => c.id === id)?.name).filter(Boolean).join(", ") || T("none", "নেই"))),
        h("div", { className: "row" }, btn(T("Attendance classes", "হাজিরার শ্রেণি"), () => assignForm(u)),
          btn(T("Remove access", "প্রবেশ বন্ধ করুন"), (e) => { if (e.target.dataset.armed) return write(store.set("users/" + u.id, { approved: false })); e.target.dataset.armed = "1"; e.target.textContent = T("Tap again", "আবার চাপুন"); }, "link"))))),
    account, X.prefsCard(),
  ];
}

// ---------- start ----------
function stopApp() { appSubs.forEach((f) => f()); appSubs = []; for (const s of viewSubs.values()) s.off?.(); viewSubs.clear(); }
function startApp() {
  if (phase === "app") return;
  phase = "app";
  const fail = (e) => toast(explain(e), true);
  appSubs.push(store.watchDoc("config/madrasah", (d) => { data.config = d; schedule(); }, fail));
  for (const name of ["classes", "exams", "notices"]) appSubs.push(store.watch(name, {}, (d) => { data[name] = d; schedule(); }, fail));
  appSubs.push(store.watch("sections", {}, (d) => { data.sections = d; schedule(); }, () => {}));
  state.notifFirst = true;
  appSubs.push(store.watchDoc("userPrefs/" + me.uid, (d) => { state.prefs = d; schedule(); }, () => {}));
  appSubs.push(store.watch(`userNotifs/${me.uid}/items`, { latest: 60 }, (d, meta) => {
    state.notifs = d; X.onNotifs(d, state.notifFirst && meta.fromCache); if (!meta.fromCache) state.notifFirst = false; schedule();
  }, () => {}));
  appSubs.push(store.watch("users", isAdmin ? {} : { where: [["approved", true]] }, (d) => { data.users = d; schedule(); }, fail));
}
function onUser(user) {
  stopApp(); me = user; isAdmin = false; profile = undefined;
  if (!user) { phase = "auth"; pubOff?.(); pubOff = store.watchDoc("config/madrasah", (d) => { data.config = d; schedule(); }, () => {}); return render(); }
  phase = "loading"; render();
  let adminKnown = false, offs = [];
  const decide = () => {
    if (!adminKnown || profile === undefined) return;
    if (!profile) { stopApp(); phase = "profile"; }
    else if (isAdmin || profile.approved) {
      if (isAdmin && !profile.approved) store.set("users/" + me.uid, { approved: true }).catch(() => {});
      startApp();
    } else { if (phase === "app") stopApp(); phase = "pending"; }
    schedule();
  };
  const fail = (e) => { loadError = explain(e); phase = "loading"; render(); };
  store.watchDoc("admins/" + user.uid, (d, meta) => {
    if (!d && meta.fromCache && navigator.onLine) return;
    const now = !!d; if (adminKnown && now !== isAdmin && phase === "app") return location.reload();
    isAdmin = now; adminKnown = true; decide();
  }, fail);
  store.watchDoc("users/" + user.uid, (d, meta) => {
    if (!d && meta.fromCache) return;
    profile = d; decide();
  }, fail);
}
async function main() {
  $("#langBtn").onclick = () => { lang = lang === "bn" ? "en" : "bn"; try { localStorage.setItem("madrasah-lang", lang); } catch (e) {} $("#dlg").close(); render(); };
  $("#menuBtn").onclick = () => go("manage");
  $("#bellBtn").onclick = () => go("notif");
  X.init({ h, btn, card, empty, T, num, latin, table, openForm, write, toast, explain, ui, data, drafts, state, render, schedule, need, viewDocs, classes, subjectsOf, teachers, userName, picker, pick, classPicker, noClasses, DEL, NOW,
    lang: () => lang, store: () => store, me: () => me, get isAdmin() { return isAdmin; } });
  addEventListener("online", schedule); addEventListener("offline", schedule);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  render();
  try {
    store = window.FIREBASE_CONFIG ? await firebaseStore(window.FIREBASE_CONFIG) : demoStore();
    if (store.demo) window.__demo = store;   // sample-data mode only, used for testing
    if (window.FIREBASE_CONFIG === undefined) throw new Error("config");
    store.onAuth(onUser);
  } catch (e) {
    loadError = T("The app could not start. Check your internet and config.js, then try again.", "অ্যাপ চালু হয়নি। ইন্টারনেট ও config.js যাচাই করে আবার চেষ্টা করুন।"); render();
  }
}
main();
