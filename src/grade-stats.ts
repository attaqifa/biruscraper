// Grade statistics computed from what SIAKAD shows. Pure functions: no campus access, no storage.

export type GradeCourse = { code: string | null; title: string; credits: number; letter: string | null; points: number | null };
export type GradeTerm = { term: string; courses: GradeCourse[]; official_ips: number | null };
export type Grades = { terms: GradeTerm[]; official_ipk: number | null };

// Letter weights used when SIAKAD lists a letter without its weight. Both "B+" and "AB" spellings are accepted.
const scale: Record<string, number> = { A: 4, 'B+': 3.5, AB: 3.5, B: 3, 'C+': 2.5, BC: 2.5, C: 2, D: 1, E: 0 };
export const letters = ['A', 'B+', 'B', 'C+', 'C', 'D', 'E'] as const;
const canonical: Record<string, string> = { AB: 'B+', BC: 'C+' };

export const normalizeLetter = (letter: string) => {
  const value = letter.trim().toUpperCase();
  return canonical[value] ?? value;
};

// A course counts toward IP only once its grade is published and has a known weight.
export function coursePoint(course: GradeCourse): number | null {
  if (course.points !== null && Number.isFinite(course.points)) return course.points;
  if (!course.letter) return null;
  return scale[course.letter.trim().toUpperCase()] ?? null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export type TermSummary = {
  term: string; credits: number; gradedCredits: number; pending: number;
  ips: number | null; official: number | null; cumulative: number | null; change: number | null;
};

// One row per term in SIAKAD order, with the running IPK after that term.
export function termSummaries(grades: Grades): TermSummary[] {
  let weight = 0, credits = 0;
  let previous: number | null = null;
  return grades.terms.map(term => {
    let termWeight = 0, graded = 0, pending = 0, total = 0;
    for (const course of term.courses) {
      total += course.credits;
      const point = coursePoint(course);
      if (point === null) { pending++; continue; }
      termWeight += point * course.credits;
      graded += course.credits;
    }
    weight += termWeight;
    credits += graded;
    const computed = graded ? round2(termWeight / graded) : null;
    const ips = term.official_ips ?? computed;
    const summary = { term: term.term, credits: total, gradedCredits: graded, pending, ips, official: term.official_ips,
      cumulative: credits ? round2(weight / credits) : null, change: ips !== null && previous !== null ? round2(ips - previous) : null };
    if (ips !== null) previous = ips;
    return summary;
  });
}

export type Totals = { credits: number; weight: number; ipk: number | null; official: number | null };

export function totals(grades: Grades): Totals {
  let weight = 0, credits = 0;
  for (const course of grades.terms.flatMap(term => term.courses)) {
    const point = coursePoint(course);
    if (point === null) continue;
    weight += point * course.credits;
    credits += course.credits;
  }
  return { credits, weight, ipk: credits ? round2(weight / credits) : null, official: grades.official_ipk };
}

// How many credits ended in each letter; unknown spellings are grouped as "Lain".
export function distribution(grades: Grades) {
  const counts = new Map<string, { courses: number; credits: number }>();
  for (const course of grades.terms.flatMap(term => term.courses)) {
    if (!course.letter) continue;
    const letter = (letters as readonly string[]).includes(normalizeLetter(course.letter)) ? normalizeLetter(course.letter) : 'Lain';
    const entry = counts.get(letter) ?? { courses: 0, credits: 0 };
    entry.courses++;
    entry.credits += course.credits;
    counts.set(letter, entry);
  }
  return [...letters, 'Lain'].filter(letter => counts.has(letter)).map(letter => ({ letter, ...counts.get(letter)! }));
}

// D and E usually need attention (retake or remedial, per the department's rules).
export const needsAttention = (grades: Grades) => grades.terms.flatMap(term => term.courses
  .filter(course => course.letter && ['D', 'E'].includes(normalizeLetter(course.letter)))
  .map(course => ({ term: term.term, ...course })));

// Courses whose improvement to A would lift the IPK most: heavy credits with a low weight.
export function biggestLevers(grades: Grades, limit = 3) {
  const { credits } = totals(grades);
  if (!credits) return [];
  return grades.terms.flatMap(term => term.courses.map(course => ({ term: term.term, course, point: coursePoint(course) })))
    .filter(entry => entry.point !== null && entry.point < 3)
    .map(entry => ({ term: entry.term, title: entry.course.title, letter: entry.course.letter, credits: entry.course.credits,
      gain: round2(entry.course.credits * (4 - entry.point!) / credits) }))
    .sort((a, b) => b.gain - a.gain || a.title.localeCompare(b.title, 'id'))
    .slice(0, limit);
}

export type TargetResult = { state: 'reached' | 'possible' | 'impossible'; ips: number | null };

// The IPS needed next term to reach a target IPK, given the credits planned for that term.
export function requiredIps(current: Pick<Totals, 'credits' | 'weight'>, target: number, nextCredits: number): TargetResult {
  if (!(nextCredits > 0) || !(target >= 0 && target <= 4)) return { state: 'impossible', ips: null };
  const needed = (target * (current.credits + nextCredits) - current.weight) / nextCredits;
  if (needed <= 0) return { state: 'reached', ips: 0 };
  // Round up so following the advice never lands just under the target.
  const ips = Math.ceil(needed * 100 - 1e-9) / 100;
  return ips > 4 ? { state: 'impossible', ips } : { state: 'possible', ips };
}

// Graduation predicate thresholds from the national rule for diploma and applied bachelor programs.
// The study program's own guide may add conditions (such as study length or no repeated course).
export function predicate(ipk: number | null) {
  if (ipk === null) return null;
  if (ipk > 3.5) return 'Pujian';
  if (ipk > 3) return 'Sangat memuaskan';
  if (ipk >= 2.76) return 'Memuaskan';
  return null;
}
