// Result calculation. Grade scale: Bangladesh GPA 5.00 system.
export function gradeFor(mark, full) {
  if (mark === "A") return { grade: "F", point: 0 };
  const pct = (mark * 100) / full;
  const scale = [[80, "A+", 5], [70, "A", 4], [60, "A-", 3.5], [50, "B", 3], [40, "C", 2], [33, "D", 1]];
  const hit = scale.find(([min]) => pct >= min - 1e-9);
  return hit ? { grade: hit[1], point: hit[2] } : { grade: "F", point: 0 };
}
export function gradeForGpa(gpa) {
  const scale = [[5, "A+"], [4, "A"], [3.5, "A-"], [3, "B"], [2, "C"], [1, "D"]];
  const hit = scale.find(([min]) => gpa >= min - 1e-9);
  return hit ? hit[1] : "F";
}
// students: [{id, roll, name}], subjects: [{id, name, full}], marks: {subjectId: {studentId: number|"A"}}
export function results(students, subjects, marks) {
  const rows = students.map((s) => {
    let total = 0, points = 0, missing = 0, failed = false;
    const cells = subjects.map((sub) => {
      const m = marks[sub.id]?.[s.id];
      if (m === undefined || m === null) { missing++; return { subject: sub, mark: null }; }
      const g = gradeFor(m, sub.full);
      if (m !== "A") total += m;
      points += g.point;
      if (g.point === 0) failed = true;
      return { subject: sub, mark: m, ...g };
    });
    const incomplete = missing > 0 || subjects.length === 0;
    const gpa = incomplete ? null : failed ? 0 : Math.round((points / subjects.length) * 100) / 100;
    return { student: s, cells, total: Math.round(total * 100) / 100, gpa,
      grade: incomplete ? null : failed ? "F" : gradeForGpa(gpa),
      status: incomplete ? "incomplete" : failed ? "fail" : "pass", position: null };
  });
  // Merit: passed students only, by GPA then total. Equal results share a position.
  const ranked = rows.filter((r) => r.status === "pass").sort((a, b) => b.gpa - a.gpa || b.total - a.total);
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    r.position = prev && prev.gpa === r.gpa && prev.total === r.total ? prev.position : i + 1;
  });
  return rows;
}
