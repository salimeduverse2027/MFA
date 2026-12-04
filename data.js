// Two data back ends with the same interface: Firebase (real) and Demo (sample data in memory).
export const DEL = Symbol("delete");
export const NOW = Symbol("now");
const V = "https://www.gstatic.com/firebasejs/13.3.0/";

export async function firebaseStore(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(V + "firebase-app.js"), import(V + "firebase-auth.js"), import(V + "firebase-firestore.js")]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (e) { db = F.getFirestore(app); }
  const conv = (v) => {
    if (v === DEL) return F.deleteField();
    if (v === NOW) return F.serverTimestamp();
    if (v && typeof v === "object" && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)]));
    return v;
  };
  const plain = (snap) => {
    const d = snap.data({ serverTimestamps: "estimate" });
    if (d?.at?.toMillis) d.at = d.at.toMillis();
    return { ...d, id: snap.id, pending: snap.metadata.hasPendingWrites };
  };
  return {
    demo: false,
    onAuth: (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)),
    signIn: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    signUp: async (e, p) => (await A.createUserWithEmailAndPassword(auth, e, p)).user.uid,
    reset: (e) => A.sendPasswordResetEmail(auth, e),
    signOut: () => A.signOut(auth),
    watch(path, opt, cb, err) {
      const parts = (opt.where || []).map(([f, v]) => F.where(f, "==", v));
      if (opt.latest) parts.push(F.orderBy("at", "desc"), F.limit(opt.latest));
      return F.onSnapshot(F.query(F.collection(db, path), ...parts), { includeMetadataChanges: true },
        (s) => cb(s.docs.map(plain), { fromCache: s.metadata.fromCache }), err);
    },
    watchDoc: (path, cb, err) => F.onSnapshot(F.doc(db, path), { includeMetadataChanges: true },
      (s) => cb(s.exists() ? plain(s) : null, { fromCache: s.metadata.fromCache }), err),
    set: (path, data) => F.setDoc(F.doc(db, path), conv(data), { merge: true }),
    add: (path, data) => F.setDoc(F.doc(F.collection(db, path)), conv(data)),
    del: (path) => F.deleteDoc(F.doc(db, path)),
  };
}

export function demoStore() {
  const docs = new Map(), subs = new Set();
  let n = 0, authCb;
  const id = () => "d" + Date.now().toString(36) + (n++).toString(36);
  const merge = (a, b) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (v === DEL) delete out[k];
      else if (v === NOW) out[k] = Date.now();
      else if (v && typeof v === "object" && !Array.isArray(v)) out[k] = merge(out[k] || {}, v);
      else out[k] = v;
    }
    return out;
  };
  const emit = () => queueMicrotask(() => subs.forEach((f) => f()));
  const put = (p, d) => { docs.set(p, merge(docs.get(p) || {}, d)); };
  const sub = (f) => { subs.add(f); queueMicrotask(() => subs.has(f) && f()); return () => subs.delete(f); };
  const row = (p) => ({ ...docs.get(p), id: p.split("/").pop() });

  put("config/madrasah", { name: "Sample Dakhil Madrasah (demo)", address: "Sample address", code: "000000", phone: "00000-000000" });
  put("admins/me", { ok: true });
  put("users/me", { name: "Demo Principal", designation: "Principal", phone: "00000-000001", email: "demo@example.com", approved: true });
  put("users/t2", { name: "Demo Teacher One", designation: "Assistant Teacher", phone: "00000-000002", email: "one@example.com", approved: true });
  put("users/t3", { name: "Demo Applicant", designation: "Teacher", phone: "00000-000003", email: "new@example.com", approved: false });
  put("classes/c8", { name: "Class 8", subjects: { quran: { name: "Quran Majid", full: 100, teacher: "t2" }, arabic: { name: "Arabic", full: 100, teacher: "me" }, math: { name: "Mathematics", full: 100, teacher: "t2" } },
    routine: { sat: "9:00 Quran Majid\n10:00 Arabic", sun: "9:00 Mathematics" } });
  ["Student A", "Student B", "Student C"].forEach((name, i) => put("students/s" + (i + 1), { classId: "c8", roll: i + 1, name, guardian: "Sample guardian", phone: "00000-00001" + i }));
  put("exams/e1", { name: "Annual Exam", year: "2026", locked: false });
  put("marks/e1_c8_quran", { examId: "e1", classId: "c8", subjectId: "quran", marks: { s1: 85, s2: 72, s3: 40 } });
  put("marks/e1_c8_arabic", { examId: "e1", classId: "c8", subjectId: "arabic", marks: { s1: 78, s2: 81, s3: 30 } });
  put("marks/e1_c8_math", { examId: "e1", classId: "c8", subjectId: "math", marks: { s1: 92, s2: 65, s3: 55 } });
  put("notices/n1", { title: "Sample notice", text: "Teachers' meeting on Saturday at 2 PM.", at: Date.now(), by: "me" });
  put("chats/group/messages/m1", { from: "t2", text: "Assalamu alaikum. This is a sample message.", at: Date.now() - 60000 });

  return {
    demo: true,
    onAuth(cb) { authCb = cb; queueMicrotask(() => cb({ uid: "me", email: "demo@example.com" })); },
    signIn: async () => authCb({ uid: "me" }), signUp: async () => "me", reset: async () => {}, signOut: async () => location.reload(),
    watch(path, opt, cb) {
      return sub(() => {
        let list = [...docs.keys()].filter((p) => p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")).map(row);
        for (const [f, v] of opt.where || []) list = list.filter((d) => d[f] === v);
        if (opt.latest) list = list.sort((a, b) => b.at - a.at).slice(0, opt.latest);
        cb(list, { fromCache: false });
      });
    },
    watchDoc: (path, cb) => sub(() => cb(docs.has(path) ? row(path) : null, { fromCache: false })),
    set: async (p, d) => { put(p, d); emit(); },
    add: async (p, d) => { put(p + "/" + id(), d); emit(); },
    del: async (p) => { docs.delete(p); emit(); },
  };
}
