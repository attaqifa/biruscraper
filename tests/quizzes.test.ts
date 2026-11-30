import assert from 'node:assert/strict';
import test from 'node:test';
import { MOODLE } from '../src/campus.ts';
import { quizFields } from '../src/quizzes.ts';

const page = (content: string) => ({
  url: new URL(MOODLE + '/mod/quiz/view.php?id=31'),
  body: `<body id="page-mod-quiz-view" class="course-10"><div id="page-header"><h1>Kuis contoh</h1></div>
    <main id="region-main">${content}</main></body>`,
});
const date = 'Friday, 4 December 2026, 10:00 AM';

test('waktu kuis belum dibuka dibaca terpisah dari informasi percobaan', () => {
  const fields = quizFields(page(`<div class="quizinfo"><p>This quiz will open ${date}</p>
    <p>This quiz will close on Friday, 4 December 2026, 10:30 AM.</p><p>Attempts allowed: 2</p></div>`), '31', '10');
  assert.equal(fields.availability, 'upcoming');
  assert.equal(fields.attempt, 'unknown');
  assert.equal(fields.opens_text, date);
  assert.equal(fields.closes_text, 'Friday, 4 December 2026, 10:30 AM');
  assert.equal(fields.closes_at, null);
  assert.throws(() => quizFields(page(''), '31', '11'), /tidak dapat dikonfirmasi/);
});

test('status selesai dibaca dari kolom state tanpa menyimpan nilai atau ulasan', () => {
  const fields = quizFields(page(`<div class="quizinfo"><p>This quiz closed on ${date}</p></div>
    <table class="quizattemptsummary"><thead><tr><th>Attempt</th><th>State</th><th>Grade</th></tr></thead>
    <tbody><tr><td>1</td><td>Finished<span>Submitted on ${date}</span></td><td>19/20</td></tr></tbody></table>`), '31', '10');
  assert.equal(fields.availability, 'closed');
  assert.equal(fields.attempt, 'submitted');
  assert.doesNotMatch(JSON.stringify(fields), /19\/20|Submitted on/);
});
