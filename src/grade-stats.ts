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

// The same thresholds as the lowest IPK (two decimals, as SIAKAD prints it) that earns each predicate, lowest first.
export const predicateSteps = [
  { name: 'Memuaskan', min: 2.76 }, { name: 'Sangat memuaskan', min: 3.01 }, { name: 'Pujian', min: 3.51 },
] as const;

// The next predicate above the current IPK and how far away it is; null at the top or without an IPK.
export function nextPredicate(ipk: number | null) {
  if (ipk === null) return null;
  const step = predicateSteps.find(entry => ipk < entry.min - 1e-9);
  return step ? { ...step, gap: round2(step.min - ipk) } : null;
}

// The lowest letter that, earned in every course, is enough for a given IPS.
export const lowestLetterFor = (ips: number) => [...letters].reverse().find(letter => scale[letter] >= ips - 1e-9) ?? null;

// How many terms at a steady IPS (a perfect 4.00 unless told otherwise) it takes to lift the IPK to a target.
// 0 when it is already met, null when the IPS can never pull the average that high.
export function termsToReach(current: Pick<Totals, 'credits' | 'weight'>, target: number, creditsPerTerm: number, ips = 4): number | null {
  if (!(creditsPerTerm > 0) || !(target >= 0 && target <= 4)) return null;
  const gap = target * current.credits - current.weight;
  if (gap <= 1e-9) return 0;
  if (ips <= target) return null;
  return Math.ceil(gap / (creditsPerTerm * (ips - target)) - 1e-9);
}

export const courseKey = (term: string, course: GradeCourse) => term + '|' + (course.code ?? course.title);

export type Improvable = {
  key: string; term: string; title: string; letter: string; point: number; credits: number;
  gain: number; weak: boolean; options: string[];
};

// Graded courses below A, the biggest possible IPK gain first. `gain` is what an A would add to the IPK, `weak` marks
// D and E (usually a retake or remedial under the department's rules) and `options` are the better letters, lowest first.
export function improvable(grades: Grades): Improvable[] {
  const { credits } = totals(grades);
  if (!credits) return [];
  return grades.terms.flatMap(term => term.courses.map(course => ({ term: term.term, course, point: coursePoint(course) })))
    .filter(entry => entry.point !== null && entry.point < 4 && entry.course.credits > 0)
    .map(entry => {
      const letter = entry.course.letter ? normalizeLetter(entry.course.letter) : '';
      return {
        key: courseKey(entry.term, entry.course), term: entry.term, title: entry.course.title, letter, point: entry.point!,
        credits: entry.course.credits, gain: round2(entry.course.credits * (4 - entry.point!) / credits),
        weak: letter === 'D' || letter === 'E', options: [...letters].reverse().filter(option => scale[option] > entry.point!),
      };
    })
    .sort((a, b) => b.gain - a.gain || a.title.localeCompare(b.title, 'id'));
}

// The grades as they would stand if some courses ended in a new letter (a retake or remedial), keyed by courseKey.
// Official figures no longer hold for a changed term, so they are dropped there.
export function withLetters(grades: Grades, changes: Record<string, string>): Grades {
  const changed = (term: GradeTerm, course: GradeCourse) => scale[changes[courseKey(term.term, course)]] !== undefined;
  return {
    official_ipk: Object.keys(changes).length ? null : grades.official_ipk,
    terms: grades.terms.map(term => ({
      ...term,
      official_ips: term.courses.some(course => changed(term, course)) ? null : term.official_ips,
      courses: term.courses.map(course => {
        if (!changed(term, course)) return course;
        const letter = changes[courseKey(term.term, course)];
        return { ...course, letter, points: scale[letter] };
      }),
    })),
  };
}
