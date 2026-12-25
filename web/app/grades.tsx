'use client';

import { useId, useState } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import {
  distribution, lowestLetterFor, nextPredicate, predicate, predicateSteps, projectIpk, requiredIps, termSummaries,
  termsToReach, totals, weakCourses, type Grades, type TermSummary, type Totals,
} from '../../src/grade-stats.ts';

const ip = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const delta = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
// A blank field is not a zero: it would read as "target already reached".
const number = (value: string) => value.trim() ? Number(value.replace(',', '.')) : NaN;
const round2 = (value: number) => Math.round(value * 100) / 100;

// One quarter step above the current IPK, the next goal most students set themselves once every predicate is reached.
const nextGoal = (ipk: number) => Math.min(4, Math.ceil((ipk + 0.01) * 4) / 4);

// Chart geometry in percent of the plot, so the same markup fits any width. The axis always runs 0 to 4.
const x = (index: number, count: number) => (index + 0.5) / count * 100 + '%';
const y = (value: number) => 100 - value / 4 * 100 + '%';
const termLabel = (term: string) => {
  const match = /^(\d{4})\/(\d{4})\s+(.+)$/.exec(term);
  return match ? [match[1].slice(2) + '/' + match[2].slice(2), match[3]] : [term];
};

function TrendChart({ summaries, goal }: { summaries: TermSummary[]; goal: { name: string; min: number } | null }) {
  const [picked, setPicked] = useState<number | null>(null);
  const count = summaries.length;
  const active = picked ?? Math.max(summaries.findLastIndex(term => term.ips !== null), 0);
  const current = summaries[active];
  const points = summaries.flatMap((term, index) => term.ips === null || term.cumulative === null ? [] : [{ index, ipk: term.cumulative }]);
  const columns = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  const describe = (term: TermSummary) => term.ips === null ? `${term.term}: nilai belum terbit`
    : `${term.term}: IPS ${ip.format(term.ips)}, IPK setelah semester ini ${term.cumulative === null ? 'belum ada' : ip.format(term.cumulative)}`;

  return <figure className="grade-chart">
    <div className="grade-chart-head">
      <h3>IPS dan IPK tiap semester</h3>
      <ul className="grade-legend">
        <li><span className="grade-key-bar"/>IPS semester</li>
        <li><svg width="22" height="12" aria-hidden="true"><line className="gs-line" x1="0" x2="22" y1="6" y2="6"/>
          <circle className="gs-dot" cx="11" cy="6" r="4"/></svg>IPK kumulatif</li>
        {goal && <li><svg width="22" height="12" aria-hidden="true"><line className="gs-goal" x1="0" x2="22" y1="6" y2="6"/></svg>
          Batas {goal.name} ({ip.format(goal.min)})</li>}
      </ul>
    </div>
    <div className="grade-plot">
      {[4, 3, 2, 1, 0].map(tick => <span key={tick} className="grade-tick" style={{ top: y(tick) }} aria-hidden="true">{tick}</span>)}
      <ol style={columns}>{summaries.map((term, index) => <li key={term.term}>
        <button type="button" aria-label={describe(term)} aria-pressed={index === active}
          onMouseEnter={() => setPicked(index)} onFocus={() => setPicked(index)} onClick={() => setPicked(index)}>
          {term.ips !== null && <span className="grade-col-bar" style={{ height: term.ips / 4 * 100 + '%' }}/>}
        </button>
      </li>)}</ol>
      <svg aria-hidden="true">
        {goal && <line className="gs-goal" x1="0" x2="100%" y1={y(goal.min)} y2={y(goal.min)}/>}
        {points.slice(1).map((point, i) => <line key={point.index} className="gs-line"
          x1={x(points[i].index, count)} y1={y(points[i].ipk)} x2={x(point.index, count)} y2={y(point.ipk)}/>)}
        {points.map(point => <circle key={point.index} className="gs-dot" cx={x(point.index, count)} cy={y(point.ipk)}
          r={point.index === active ? 7 : 5}/>)}
      </svg>
    </div>
    <ol className="grade-xlabels" style={columns}>{summaries.map(term => <li key={term.term}>
      {termLabel(term.term).map(part => <span key={part}>{part}</span>)}
    </li>)}</ol>
    <figcaption className="grade-readout" aria-hidden="true">
      <strong>{current.term}</strong>{' · '}
      {current.ips === null ? 'Nilai belum terbit' : <>IPS <strong>{ip.format(current.ips)}</strong>
        {current.change !== null && <> ({delta.format(current.change)} dari semester sebelumnya)</>}
        {current.cumulative !== null && <> · IPK <strong>{ip.format(current.cumulative)}</strong></>}</>}
    </figcaption>
    <p className="grade-note">Arahkan kursor atau ketuk satu semester untuk melihat angkanya.</p>
  </figure>;
}

type Plan = { current: Pick<Totals, 'credits' | 'weight'>; ipk: number; perTerm: number };

function Planner({ current, ipk, perTerm }: Plan) {
  const id = useId();
  const open = predicateSteps.filter(step => ipk < step.min - 1e-9);
  const [target, setTarget] = useState(() => ip.format(open[0]?.min ?? nextGoal(ipk)));
  const goal = number(target);
  const result = requiredIps(current, goal, perTerm);
  const valid = result.ips !== null;
  const letter = result.state === 'possible' ? lowestLetterFor(result.ips!) : null;
  const scenarios = valid && result.state !== 'reached'
    ? [3, 3.5, 4].map(value => ({ value, terms: termsToReach(current, goal, perTerm, value) })) : [];

  return <section className="grade-panel" aria-labelledby={id + 'title'}>
    <h4 id={id + 'title'}>Rencana mencapai target</h4>
    <p className="grade-hint">Isi target IPK, lihat IPS yang dibutuhkan.</p>
    {open.length > 0 && <div className="grade-chips" role="group" aria-label="Target cepat">
      {open.map(step => <button key={step.name} type="button" aria-pressed={goal === step.min}
        onClick={() => setTarget(ip.format(step.min))}>{step.name} · {ip.format(step.min)}</button>)}
    </div>}
    <div className="grade-fields">
      <label htmlFor={id + 'target'}>Target IPK
        <input id={id + 'target'} inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)}/>
      </label>
    </div>
    <p role="status" className="grade-result">
      {!valid ? 'Isi target antara 0 dan 4 serta jumlah SKS lebih dari 0.'
        : result.state === 'reached' ? 'Target ini tetap tercapai selama semua mata kuliah semester depan lulus.'
        : result.state === 'possible' ? <>{ipk >= goal - 1e-9 ? 'IPK sekarang sudah di atas target. Agar tidak turun di bawahnya, IPS' : 'Perlu IPS'} minimal <strong>{ip.format(result.ips!)}</strong> semester depan
          {letter && <>, setara rata-rata nilai <strong>{letter}</strong>{letter !== 'A' && ' atau lebih'}</>}.</>
        : 'Satu semester belum cukup, bahkan dengan IPS 4,00. Lihat berapa semester yang dibutuhkan di bawah.'}
    </p>
    {scenarios.length > 0 && <>
      <p className="grade-scenarios-title">Kalau tiap semester {perTerm} SKS dengan IPS konsisten:</p>
      <ul className="grade-scenarios">{scenarios.map(scenario => <li key={scenario.value}>
        <span>IPS {ip.format(scenario.value)}</span>
        <strong>{scenario.terms === null ? 'Tidak tercapai' : scenario.terms + ' semester'}</strong>
      </li>)}</ul>
    </>}
  </section>;
}

// IPS values a student can reach for in one click; the first chip repeats the latest term.
const paces = [2.5, 3, 3.5, 4];

function NextTerm({ current, ipk, perTerm, before, latest }: Plan & { before: number | null; latest: number | null }) {
  const id = useId();
  const [value, setValue] = useState(() => ip.format(latest ?? 3));
  const ips = number(value);
  const after = projectIpk(current, perTerm, ips);
  const honor = after === null ? null : predicate(after);
  const letter = after === null ? null : lowestLetterFor(ips);
  const chips = [...new Set([...(latest === null ? [] : [latest]), ...paces])];

  return <section className="grade-panel" aria-labelledby={id + 'title'}>
    <h4 id={id + 'title'}>Simulasi semester depan</h4>
    <p className="grade-hint">Isi IPS yang Anda perkirakan, lihat IPK sesudahnya.</p>
    <div className="grade-chips" role="group" aria-label="IPS cepat">
      {chips.map(pace => <button key={pace} type="button" aria-pressed={ips === pace} onClick={() => setValue(ip.format(pace))}>
        {pace === latest ? `Sama seperti terakhir · ${ip.format(pace)}` : ip.format(pace)}</button>)}
    </div>
    <div className="grade-fields">
      <label htmlFor={id + 'ips'}>IPS semester depan
        <input id={id + 'ips'} inputMode="decimal" value={value} onChange={event => setValue(event.target.value)}/>
      </label>
    </div>
    <p role="status" className="grade-result">
      {after === null ? 'Isi IPS antara 0 dan 4 serta jumlah SKS lebih dari 0.' : <>
        IPK menjadi <strong>{ip.format(after)}</strong>
        {before !== null && <> ({delta.format(round2(after - before))} dari {ip.format(before)})</>}.
        {' '}Predikat: {honor ?? 'belum masuk kategori predikat'}
        {honor && honor !== predicate(ipk) && after > ipk && ' (naik)'}.
        {letter && <> IPS ini setara rata-rata nilai <strong>{letter}</strong>{letter !== 'A' && ' atau lebih'}.</>}
      </>}
    </p>
  </section>;
}

function WeakNotice({ grades }: { grades: Grades }) {
  const weak = weakCourses(grades);
  if (!weak.length) return null;
  return <div className="grade-alert" role="note" aria-label="Nilai D atau E">
    <TriangleAlert size={18} aria-hidden="true"/>
    <div>
      <strong>Nilai D atau E ({weak.length} mata kuliah)</strong>
      <ul>{weak.map(course => <li key={course.term + course.title}>
        {course.title} · nilai {course.letter} · {course.credits} SKS · {course.term}</li>)}</ul>
      <p>Nilai ini biasanya perlu diulang atau diperbaiki menurut aturan jurusan. Tanyakan caranya ke dosen wali.</p>
    </div>
  </div>;
}

export function GradeStats({ grades }: { grades: Grades }) {
  const sksId = useId();
  const [credits, setCredits] = useState('20');
  const summaries = termSummaries(grades);
  const total = totals(grades);
  const shown = total.official ?? total.ipk;
  const graded = summaries.some(term => term.ips !== null);
  const pending = summaries.some(term => term.pending > 0);
  const latest = summaries.findLast(term => term.ips !== null);
  const letters = distribution(grades);
  const widest = Math.max(...letters.map(entry => entry.credits), 1);
  const honor = predicate(shown);
  const goal = nextPredicate(shown);

  if (shown === null) return <p>Belum ada nilai yang terbit di SIAKAD.</p>;
  return <>
    <dl className="grade-summary">
      <div><dt>IPK</dt><dd>{ip.format(shown)}</dd></div>
      <div><dt>SKS bernilai</dt><dd>{total.credits}</dd></div>
      {latest && <div><dt>IPS terakhir</dt><dd>{ip.format(latest.ips!)}
        {latest.change !== null && <small>{delta.format(latest.change)} dari semester sebelumnya</small>}</dd></div>}
      <div><dt>Perkiraan predikat</dt><dd>{honor ?? 'Belum ada'}
        <small>Jika lulus dengan IPK ini</small>
        {goal && <small>Naik ke {goal.name}: IPK {ip.format(goal.min)}, kurang {ip.format(goal.gap)}</small>}</dd></div>
    </dl>

    <WeakNotice grades={grades}/>

    {graded && <TrendChart summaries={summaries} goal={goal}/>}

    <details className="fold grade-next"><summary><h3>Simulasi dan target IPK</h3><ChevronDown size={16} aria-hidden="true"/></summary>
      <p className="grade-note">Mata kuliah berganti tiap semester, jadi IPK digerakkan lewat IPS semester berikutnya.</p>
      <label className="grade-credits" htmlFor={sksId}>SKS yang akan diambil
        <input id={sksId} inputMode="numeric" value={credits} onChange={event => setCredits(event.target.value)}/>
      </label>
      <div className="grade-columns">
        <NextTerm current={total} ipk={shown} perTerm={number(credits)} before={total.ipk} latest={latest?.ips ?? null}/>
        <Planner current={total} ipk={shown} perTerm={number(credits)}/>
      </div>
    </details>

    <details className="fold"><summary><h3>Angka tiap semester</h3><ChevronDown size={16} aria-hidden="true"/></summary>
    <table className="attendance-table grade-terms">
      <caption>IPS tiap semester dan IPK setelah semester itu.</caption>
      <thead><tr><th scope="col">Semester</th><th scope="col">SKS</th><th scope="col">IPS</th>
        <th scope="col">Perubahan</th><th scope="col">IPK</th></tr></thead>
      <tbody>{summaries.map(term => <tr key={term.term}>
        <th scope="row">{term.term}</th>
        <td>{term.credits || '–'}</td>
        <td>{term.ips === null ? <small>Belum terbit</small> : ip.format(term.ips)}</td>
        <td>{term.change === null ? '–' : delta.format(term.change)}</td>
        <td>{term.cumulative === null ? '–' : ip.format(term.cumulative)}</td>
      </tr>)}</tbody>
    </table>
    {pending && <p className="grade-note">Nilai yang belum terbit tidak dihitung dalam IPS dan IPK.</p>}
    </details>

    <details className="fold grade-distribution"><summary><h3>Sebaran nilai</h3><ChevronDown size={16} aria-hidden="true"/></summary>
      <ul className="grade-bars">{letters.map(entry => <li key={entry.letter}>
        <span className="grade-letter">{entry.letter}</span>
        <span className="grade-bar"><span style={{ width: entry.credits / widest * 100 + '%' }}/></span>
        <span>{entry.courses} mk · {entry.credits} SKS</span>
      </li>)}</ul>
    </details>

    <details className="fold grade-courses"><summary><h3>Nilai tiap mata kuliah</h3><ChevronDown size={16} aria-hidden="true"/></summary>
      {grades.terms.filter(term => term.courses.length).map(term => <table key={term.term} className="attendance-table">
        <caption>{term.term}</caption>
        <thead><tr><th scope="col">Mata kuliah</th><th scope="col">SKS</th><th scope="col">Nilai</th></tr></thead>
        <tbody>{term.courses.map(course => <tr key={(course.code ?? '') + course.title}>
          <th scope="row">{course.title}</th><td>{course.credits}</td><td>{course.letter ?? <small>Belum terbit</small>}</td>
        </tr>)}</tbody>
      </table>)}
    </details>
    <p className="grade-note">SIAKAD tidak menampilkan IPS dan IPK, jadi angka ini dihitung dari SKS dan huruf mutu
      (A 4, B+ 3,5, B 3, C+ 2,5, C 2, D 1, E 0). Angka resmi tetap yang tercantum di KHS dan transkrip.</p>
  </>;
}
