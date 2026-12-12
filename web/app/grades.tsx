'use client';

import { useId, useState } from 'react';
import {
  biggestLevers, distribution, needsAttention, predicate, requiredIps, termSummaries, totals, type Grades,
} from '../../src/grade-stats.ts';

const ip = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const delta = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const number = (value: string) => Number(value.replace(',', '.'));

// Starts the simulator one quarter step above the current IPK, the next goal most students set themselves.
const nextGoal = (ipk: number) => Math.min(4, Math.ceil((ipk + 0.01) * 4) / 4).toFixed(2);

function TargetSimulator({ current, ipk }: { current: { credits: number; weight: number }; ipk: number }) {
  const id = useId();
  const [target, setTarget] = useState(nextGoal(ipk));
  const [credits, setCredits] = useState('20');
  const result = requiredIps(current, number(target), number(credits));
  return <div className="grade-simulator">
    <h3>Simulasi target IPK</h3>
    <div className="grade-simulator-fields">
      <label htmlFor={id + 'target'}>Target IPK
        <input id={id + 'target'} inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)}/>
      </label>
      <label htmlFor={id + 'credits'}>SKS semester depan
        <input id={id + 'credits'} inputMode="numeric" value={credits} onChange={event => setCredits(event.target.value)}/>
      </label>
    </div>
    <p role="status" className="grade-simulator-result">
      {result.state === 'reached' ? 'Target ini tetap tercapai selama semua mata kuliah semester depan lulus.'
        : result.state === 'possible' ? <>Perlu IPS minimal <strong>{ip.format(result.ips!)}</strong> pada semester depan.</>
        : result.ips === null ? 'Isi target antara 0 dan 4 serta jumlah SKS lebih dari 0.'
        : 'Belum bisa dicapai dalam satu semester. Coba target lebih rendah atau hitung untuk dua semester.'}
    </p>
  </div>;
}

export function GradeStats({ grades }: { grades: Grades }) {
  const summaries = termSummaries(grades);
  const total = totals(grades);
  const shown = total.official ?? total.ipk;
  const latest = summaries.findLast(term => term.ips !== null);
  const pending = summaries.some(term => term.pending > 0);
  const letters = distribution(grades);
  const widest = Math.max(...letters.map(entry => entry.credits), 1);
  const attention = needsAttention(grades);
  const levers = biggestLevers(grades);
  const honor = predicate(shown);

  if (shown === null) return <p>Belum ada nilai yang terbit di SIAKAD.</p>;
  return <>
    <dl className="grade-summary">
      <div><dt>IPK</dt><dd>{ip.format(shown)}</dd></div>
      <div><dt>SKS bernilai</dt><dd>{total.credits}</dd></div>
      {latest && <div><dt>IPS terakhir</dt><dd>{ip.format(latest.ips!)}
        {latest.change !== null && <small>{delta.format(latest.change)} dari semester sebelumnya</small>}</dd></div>}
      <div><dt>Perkiraan predikat</dt><dd>{honor ?? 'Belum masuk kategori predikat'}<small>Jika lulus dengan IPK ini</small></dd></div>
    </dl>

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

    <div className="grade-columns">
      <div>
        <h3>Sebaran nilai</h3>
        <ul className="grade-bars">{letters.map(entry => <li key={entry.letter}>
          <span className="grade-letter">{entry.letter}</span>
          <span className="grade-bar"><span style={{ width: entry.credits / widest * 100 + '%' }}/></span>
          <span>{entry.courses} mk · {entry.credits} SKS</span>
        </li>)}</ul>
      </div>
      <div>
        <h3>Yang paling mengangkat IPK</h3>
        {levers.length ? <ul className="grade-list">{levers.map(lever => <li key={lever.term + lever.title}>
          <strong>{lever.title}</strong>
          <small>{lever.letter} · {lever.credits} SKS · {lever.term}. Bila diperbaiki menjadi A, IPK naik sekitar {ip.format(lever.gain)}.</small>
        </li>)}</ul> : <p>Semua mata kuliah bernilai B atau lebih.</p>}
        {attention.length > 0 && <>
          <h3>Perlu perhatian</h3>
          <ul className="grade-list warn">{attention.map(course => <li key={course.term + course.title}>
            <strong>{course.title}</strong><small>Nilai {course.letter} · {course.term}. Tanyakan aturan perbaikan atau
              mengulang ke dosen wali.</small>
          </li>)}</ul>
        </>}
      </div>
      <TargetSimulator current={total} ipk={shown}/>
    </div>

    <details className="data-note grade-courses">
      <summary>Rincian mata kuliah</summary>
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
