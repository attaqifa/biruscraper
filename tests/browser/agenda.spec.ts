import { expect, test } from '@playwright/test';
import type { Snapshot, Task } from '../../web/app/model.ts';

test('detail tugas memuat instruksi, mengunduh lampiran, dan menampilkan kegagalan Moodle', async ({ page }, info) => {
  const checked = '2026-11-30T01:00:00Z';
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_complete_at: checked, last_attempt_at: checked },
    courses: [{ course_key: 'moodle:10', name: 'Basis Data', state: 'complete', checked_at: checked, last_complete_at: checked }],
    assignments: [{ id: '21', course_key: 'moodle:10', title: 'Tugas normalisasi', submission: 'not_submitted',
      due_at: null, due_text: null, grading_text: null, checked_at: checked }],
  };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  let available = true;
  await page.route('**/api/assignment?*', route => {
    if (!new URL(route.request().url()).searchParams.has('file')) {
      return route.fulfill({ json: { instructions: 'Buat diagram.\nSimpan hasil dalam PDF.',
        attachments: [{ id: 'soal', name: 'Soal-normalisasi-basis-data-dan-kriteria-penilaian-tugas.pdf' }] } });
    }
    return available ? route.fulfill({ contentType: 'application/octet-stream', body: 'fixture PDF' })
      : route.fulfill({ status: 404, json: { error: 'Lampiran sudah dipindahkan atau tidak tersedia.' } });
  });
  await page.goto('/');
  const row = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Tugas normalisasi' }) });
  const details = row.getByRole('button', { name: 'Tugas normalisasi' });
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await expect(row.getByText('Buat diagram. Simpan hasil dalam PDF.')).toBeVisible();
  const button = row.getByRole('button', { name: /^Unduh Soal/ });
  await expect(button).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await row.screenshot({ path: info.outputPath('task-detail.png') });

  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe('Soal-normalisasi-basis-data-dan-kriteria-penilaian-tugas.pdf');
  expect(await download.failure()).toBeNull();
  available = false;
  await button.click();
  await expect(row.getByRole('alert')).toHaveText('Lampiran sudah dipindahkan atau tidak tersedia.');
  await details.click();
  await expect(button).toBeHidden();
});

test('Akademik menampilkan durasi presensi, periode cetak, dan data terakhir', async ({ page }, info) => {
  const now = '2026-11-30T01:00:00Z';
  const term = '2026/2027 Ganjil';
  await page.clock.setFixedTime(new Date(now));
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_attempt_at: now, last_complete_at: now },
    courses: [], assignments: [], academics: {
      attendance: { data: { term, courses: [
        { title: 'Basis Data', unexcused: 50, excused: 0, sick: 80 },
        { title: 'Pemrograman Web', unexcused: 30, excused: 45, sick: 0 },
      ] }, checked_at: now, failed: false },
      krs: { data: { term, print_starts_on: '2026-08-10', print_ends_on: '2026-09-14' }, checked_at: now, failed: false },
    },
  };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Menu utama' });
  await menu.getByRole('link', { name: 'Akademik' }).click();
  await expect(menu.getByRole('link', { name: 'Akademik' })).toHaveAttribute('aria-current', 'page');
  const attendance = page.getByRole('region', { name: 'Presensi' });
  const krs = page.getByRole('region', { name: 'Kartu Rencana Studi' });
  await expect(attendance.getByRole('row', { name: /Basis Data/ })).toContainText('0:50');
  await expect(attendance.getByRole('row', { name: /Total/ })).toContainText('1:20');
  await expect(attendance.getByRole('link', { name: 'Buka presensi di SIAKAD' })).toHaveAttribute('href',
    'https://siakad.polinema.ac.id/mahasiswa/presensi/index/gm/akademik');
  // The active term's alpa is paid back next semester, so its kompen is twice the alpa. Durations read like SIAKAD without the trailing ":0".
  await expect(attendance.getByRole('row', { name: /Basis Data/ })).toContainText('1:40');
  await expect(attendance.getByRole('row', { name: /Basis Data/ })).not.toContainText(/JP|,\d/);
  await expect(attendance.getByRole('combobox')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  expect(await menu.evaluate(nav => nav.getBoundingClientRect().right <= document.documentElement.clientWidth - 10)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('academics.png'), fullPage: true });

  // One part at a time; the open tab is in the URL, so a reload keeps it.
  await page.getByRole('button', { name: 'KRS' }).click();
  await expect(attendance).toHaveCount(0);
  await expect(krs.getByText('Periode cetak')).toBeVisible();
  await page.reload();
  await expect(krs.getByText('Sudah berakhir')).toBeVisible();
  await page.getByRole('button', { name: /^Presensi/ }).click();

  data.academics!.attendance!.failed = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(attendance.getByText('Pembaruan gagal.', { exact: false })).toBeVisible();
  await expect(attendance.getByText('Basis Data')).toBeVisible();
  data.academics!.attendance = { data: { term, courses: [] }, checked_at: now, failed: false };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(attendance.getByText('Belum ada catatan alpa, izin, atau sakit pada semester ini.')).toBeVisible();
  await expect(attendance.getByText('Basis Data')).toHaveCount(0);
});

test('Presensi memilih semester dan menghitung kompen yang berlipat tiap semester belum lunas', async ({ page }, info) => {
  const now = '2026-11-30T01:00:00Z';
  await page.clock.setFixedTime(new Date(now));
  const oldest = { term: '2025/2026 Ganjil', courses: [{ title: 'Algoritma', unexcused: 50, excused: 0, sick: 0 }] };
  const older = { term: '2025/2026 Genap', courses: [
    { title: 'Basis Data', unexcused: 100, excused: 0, sick: 0 },
    { title: 'Jaringan Komputer', unexcused: 50, excused: 50, sick: 0 },
    { title: 'Matematika Diskrit', unexcused: 0, excused: 0, sick: 100 },
  ] };
  const current = { term: '2026/2027 Ganjil', courses: [{ title: 'Pemrograman Web', unexcused: 50, excused: 75, sick: 0 }] };
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_attempt_at: now, last_complete_at: now },
    courses: [], assignments: [], compensation: [],
    academics: { attendance: { data: { ...current, terms: [oldest, older, current] }, checked_at: now, failed: false } },
  };
  const sent: unknown[] = [];
  await page.route('**/api/member', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: data });
    const input = route.request().postDataJSON();
    sent.push(input);
    data.compensation = input.done ? [{ term: input.term, title: input.title, done_at: now, paid_term: current.term }] : [];
    return route.fulfill({ status: 204 });
  });
  await page.goto('/?view=akademik');
  const attendance = page.getByRole('region', { name: 'Presensi' });
  const owed = attendance.getByRole('status', { name: 'Kompen semester ini' });
  const picker = attendance.getByRole('combobox', { name: 'Semester' });
  await expect(picker).toHaveValue('2026/2027 Ganjil');
  await expect(page.getByRole('button', { name: 'Presensi ada kompen belum lunas' })).toHaveAttribute('aria-pressed', 'true');
  // 0:50 × 4 (one semester late) + (1:40 + 0:50) × 2 = 3:20 + 5 (a zero remainder drops its ":0").
  await expect(owed).toContainText('Kompen yang harus dibayar semester ini: 8:20');
  await expect(owed).toContainText('Dari alpa 2025/2026 Ganjil: 3:20 (×4, telat 1 semester)');
  await expect(owed).toContainText('berlipat jadi 16:40');
  await expect(attendance.getByRole('columnheader', { name: 'Kompen nanti' })).toBeVisible();
  await expect(attendance.getByRole('row', { name: /Pemrograman Web/ })).toContainText('1:40×2 semester depan');
  await expect(attendance.getByRole('checkbox')).toHaveCount(0);

  await owed.getByRole('button', { name: 'Buka 2025/2026 Ganjil' }).click();
  await expect(picker).toHaveValue('2025/2026 Ganjil');
  await expect(attendance.getByRole('row', { name: /Algoritma/ })).toContainText('3:20×4');

  await owed.getByRole('button', { name: 'Buka 2025/2026 Genap' }).click();
  await expect(picker).toHaveValue('2025/2026 Genap');
  await expect(attendance.getByRole('row', { name: /Basis Data/ })).toContainText('3:20');
  await expect(attendance.getByRole('row', { name: /Matematika Diskrit/ }).getByRole('checkbox')).toHaveCount(0);
  await attendance.getByRole('checkbox', { name: 'Kompen Basis Data lunas' }).check();
  expect(sent).toEqual([{ action: 'compensation', term: '2025/2026 Genap', title: 'Basis Data', done: true }]);
  await expect(attendance.getByRole('checkbox', { name: 'Kompen Basis Data lunas' })).toBeChecked();
  await expect(attendance.getByRole('row', { name: /Basis Data/ })).toContainText('Lunas ×2');
  await expect(owed).toContainText(/Kompen yang harus dibayar semester ini: 5(?![:\d])/);
  await expect(attendance.getByRole('row', { name: /Total/ })).toContainText('1:40sisa dari 5');
  await attendance.getByText('Cara menghitung kompen').click();
  await expect(attendance.getByText('berlipat 2× lagi', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await attendance.screenshot({ path: info.outputPath('attendance-compensation.png') });
});

test('Nilai dan IPK menampilkan grafik per semester, peringatan nilai E, simulasi semester depan, dan rencana target', async ({ page }, info) => {
  const now = '2026-11-30T01:00:00Z';
  const course = (title: string, credits: number, letter: string | null) => ({ code: null, title, credits, letter, points: null });
  // IPS 3,00 · 2,33 · 4,00 and the running IPK 3,00 · 2,67 · 2,86. Pemrograman Web has no grade yet, so its 3 SKS stay out.
  const terms = [
    { term: '2025/2026 Ganjil', official_ips: null, courses: [course('Algoritma', 3, 'A'), course('Basis Data', 3, 'C')] },
    { term: '2025/2026 Genap', official_ips: null, courses: [course('Jaringan Komputer', 4, 'B+'), course('Statistika', 2, 'E')] },
    { term: '2026/2027 Ganjil', official_ips: null, courses: [course('Pemrograman Web', 3, null), course('Etika', 2, 'A')] },
  ];
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_attempt_at: now, last_complete_at: now },
    courses: [], assignments: [],
    academics: { grades: { data: { official_ipk: null, terms }, checked_at: now, failed: false } },
  };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.goto('/?view=akademik');
  await page.getByRole('button', { name: 'Nilai ada nilai D atau E' }).click();
  const grades = page.getByRole('region', { name: 'Nilai dan IPK' });

  const summary = grades.locator('.grade-summary');
  await expect(summary).toContainText('IPK2,86');
  await expect(summary).toContainText('SKS bernilai14');
  await expect(summary).toContainText('IPS terakhir4,00');
  await expect(summary).toContainText('Naik ke Sangat memuaskan: IPK 3,01, kurang 0,15');

  // Chart: one column per term, the latest graded term is selected, and hover, focus or tap moves the readout.
  const chart = grades.locator('figure.grade-chart');
  const columns = chart.getByRole('button');
  const readout = chart.locator('.grade-readout');
  await expect(columns).toHaveCount(3);
  await expect(columns.nth(1)).toHaveAccessibleName('2025/2026 Genap: IPS 2,33, IPK setelah semester ini 2,67');
  await expect(columns.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(readout).toContainText('2026/2027 Ganjil · IPS 4,00');
  await expect(readout).toContainText('IPK 2,86');
  await columns.nth(1).click();
  await expect(columns.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(readout).toContainText('2025/2026 Genap · IPS 2,33');
  await expect(readout).toContainText('IPK 2,67');
  await columns.nth(0).focus();
  await expect(readout).toContainText('2025/2026 Ganjil · IPS 3,00 · IPK 3,00');
  const aligned = await chart.evaluate(figure => {
    const centers = (rects: DOMRect[]) => rects.map(rect => rect.x + rect.width / 2);
    const buttons = centers([...figure.querySelectorAll('.grade-plot ol button')].map(node => node.getBoundingClientRect()));
    const dots = [...figure.querySelectorAll('.grade-plot circle.gs-dot')].map(node => node.getBoundingClientRect());
    const bar = figure.querySelector('.grade-plot .grade-col-bar')!.getBoundingClientRect();
    return { dots: dots.length, x: centers(dots).map((center, index) => Math.abs(center - buttons[index])),
      y: Math.abs(dots[0].y + dots[0].height / 2 - bar.y) };
  });
  expect(aligned.dots).toBe(3);
  expect(Math.max(...aligned.x)).toBeLessThan(2); // each IPK dot sits above its own term's column
  expect(aligned.y).toBeLessThan(2.5); // the first term's IPK equals its IPS, so the dot rides on its bar top

  await grades.screenshot({ path: info.outputPath('grades-closed.png') });
  await expect(grades.getByLabel('SKS yang akan diambil')).toBeHidden();
  for (const name of ['Simulasi dan target IPK', 'Angka tiap semester', 'Sebaran nilai']) await grades.getByRole('heading', { name }).click();
  const table = grades.getByRole('table', { name: /IPS tiap semester/ });
  await expect(table.getByRole('row', { name: /2025\/2026 Genap/ })).toContainText('2,33');
  await expect(table.getByRole('row', { name: /2025\/2026 Genap/ })).toContainText('2,67');
  await expect(grades.getByText('Nilai yang belum terbit tidak dihitung dalam IPS dan IPK.')).toBeVisible();
  await expect(grades.locator('.grade-distribution')).toContainText('2 mk · 5 SKS');

  // D and E grades get a note with an icon and a label, not a colour alone.
  const weak = grades.getByRole('note', { name: 'Nilai D atau E' });
  await expect(weak).toContainText('Nilai D atau E (1 mata kuliah)');
  await expect(weak).toContainText('Statistika · nilai E · 2 SKS · 2025/2026 Genap');
  await expect(weak).toContainText('Tanyakan caranya ke dosen wali.');

  // Next term: past grades stay as they are, so the simulation starts from the latest IPS and moves the IPK forward.
  const credits = grades.getByLabel('SKS yang akan diambil');
  await expect(credits).toHaveValue('20');
  const simulation = grades.getByRole('region', { name: 'Simulasi semester depan' });
  const projected = simulation.getByRole('status');
  await expect(simulation.getByLabel('IPS semester depan')).toHaveValue('4,00');
  await expect(simulation.getByRole('button', { name: 'Sama seperti terakhir · 4,00' })).toHaveAttribute('aria-pressed', 'true');
  await expect(simulation.getByRole('button')).toHaveCount(4);
  await expect(projected).toContainText('IPK menjadi 3,53 (+0,67 dari 2,86). Predikat: Pujian (naik).');
  await expect(projected).toContainText('setara rata-rata nilai A.');
  await simulation.getByRole('button', { name: '3,00', exact: true }).click();
  await expect(simulation.getByLabel('IPS semester depan')).toHaveValue('3,00');
  await expect(projected).toContainText('IPK menjadi 2,94 (+0,08 dari 2,86). Predikat: Memuaskan.');
  await expect(projected).toContainText('B atau lebih');
  await simulation.getByLabel('IPS semester depan').fill('5');
  await expect(projected).toContainText('Isi IPS antara 0 dan 4');
  await simulation.getByLabel('IPS semester depan').fill('3,5');
  await expect(projected).toContainText('IPK menjadi 3,24');
  await expect(summary).toContainText('IPK2,86'); // the real figures never move

  // Planner: the next unreached predicate is the default goal, with the IPS it takes and how many terms each pace needs.
  const planner = grades.getByRole('region', { name: 'Rencana mencapai target' });
  const needed = planner.getByRole('status');
  const scenarios = planner.getByRole('listitem');
  await expect(planner.getByRole('button', { name: /^Memuaskan/ })).toHaveCount(0);
  await expect(planner.getByRole('button', { name: 'Sangat memuaskan · 3,01' })).toHaveAttribute('aria-pressed', 'true');
  await expect(planner.getByLabel('Target IPK')).toHaveValue('3,01');
  await expect(needed).toContainText('Perlu IPS minimal 3,12 semester depan');
  await expect(needed).toContainText('B+ atau lebih');
  await expect(scenarios.nth(0)).toContainText(/IPS 3,00\s*Tidak tercapai/);
  await expect(scenarios.nth(1)).toContainText(/IPS 3,50\s*1 semester/);
  await planner.getByRole('button', { name: 'Pujian · 3,51' }).click();
  await expect(planner.getByLabel('Target IPK')).toHaveValue('3,51');
  await expect(needed).toContainText('Perlu IPS minimal 3,97');
  await expect(scenarios.nth(2)).toContainText(/IPS 4,00\s*1 semester/);
  await credits.fill('0'); // one SKS field drives both panels
  await expect(needed).toContainText('Isi target antara 0 dan 4 serta jumlah SKS lebih dari 0.');
  await expect(projected).toContainText('Isi IPS antara 0 dan 4 serta jumlah SKS lebih dari 0.');
  await expect(scenarios).toHaveCount(0);
  await credits.fill('20');
  await planner.getByLabel('Target IPK').fill('2,5');
  await expect(needed).toContainText('IPK sekarang sudah di atas target. Agar tidak turun di bawahnya, IPS minimal 2,25');
  await planner.getByLabel('Target IPK').fill('1,1');
  await expect(needed).toContainText('Target ini tetap tercapai');

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await grades.screenshot({ path: info.outputPath('grades.png') });

  // A long study history must still fit: eight terms, the last one not graded yet.
  const years = ['2023/2024', '2024/2025', '2025/2026', '2026/2027'];
  data.academics!.grades!.data!.terms = years.flatMap(year => ['Ganjil', 'Genap'].map(half => year + ' ' + half)).map((term, index) => ({
    term, official_ips: null, courses: [course('Mata kuliah ' + index, 4, index === 7 ? null : ['A', 'B+', 'B', 'C+'][index % 4])],
  }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(chart.getByRole('button')).toHaveCount(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await chart.screenshot({ path: info.outputPath('grades-long-history.png') });
});

test('kalender akademik memakai tanggal resmi dan menyertakan kedua semester', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-11-30T01:00:00Z'));
  const data: Snapshot = { account: { connection: 'connected', sync: 'complete', last_attempt_at: null, last_complete_at: null },
    courses: [], assignments: [] };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.goto('/?view=jadwal');
  const panel = page.getByRole('region', { name: 'Kalender akademik' });
  const overview = panel.locator('.academic-calendar-overview');
  await expect(overview).toContainText('Tahun akademik 2026/2027');
  await expect(overview).toContainText('Ujian Akhir Semester (UAS)');
  await expect(overview).toContainText('14–18 Des 2026 · Semester Ganjil');
  await panel.getByText('Lihat semua tanggal').click();
  await expect(panel.getByRole('heading', { name: 'Semester Genap' })).toBeVisible();
  await expect(panel.getByText('24 Des 2026–6 Feb 2027')).toBeVisible();
  await expect(panel.getByText('25–29 Jan 2027')).toBeVisible();
  await expect(panel.getByText('14–18 Jun 2027')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Buka kalender resmi Polinema' })).toHaveAttribute('href',
    'https://www.polinema.ac.id/akademik/mahasiswa/kalender-akademik/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('academic-calendar.png'), fullPage: true });
  await expect(panel.getByText('Hari Raya Natal')).toBeHidden();
  await panel.getByText('Hari libur nasional').click();
  await expect(panel.getByText('Hari Raya Natal')).toBeVisible();

  await page.clock.setFixedTime(new Date('2027-01-24T17:00:00Z'));
  await page.reload();
  await expect(overview).toContainText('25–29 Jan 2027 · Semester Genap');
  await page.clock.setFixedTime(new Date('2027-09-01T00:00:00Z'));
  await page.reload();
  await expect(overview).toContainText('Lihat sumber Polinema untuk kalender tahun berjalan.');
});

test('agenda kuis menampilkan WIB, tautan Moodle, dan riwayat yang bisa dibuka', async ({ page }, info) => {
  const now = '2026-11-30T01:00:00Z';
  await page.clock.setFixedTime(new Date(now));
  const base = { course_key: 'moodle:10', checked_at: now, opens_text: null, closes_text: null, opens_at: null, closes_at: null };
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_complete_at: now, last_attempt_at: now },
    courses: [{ course_key: base.course_key, name: 'Basis Data', state: 'complete', checked_at: now, last_complete_at: now, quiz_scan_complete: true }],
    schedule: { checked_at: now, failed: false, week: { class_name: 'UJI-1', term: 'Ganjil', meetings: [
      { weekday: 1, starts_at: '10:00', ends_at: '11:40', code: 'BD', title: 'Basis Data', room: 'Ruang A3', lecturer: null, link: null },
    ] } },
    assignments: [{ id: '21', course_key: base.course_key, title: 'Tugas normalisasi', submission: 'not_submitted',
      due_at: '2026-11-30T10:00:00Z', due_text: 'Today', grading_text: null, checked_at: now }],
    quizzes: [
      { ...base, id: '1', title: 'Kuis indeks dan kueri', availability: 'open', attempt: 'in_progress', closes_at: '2026-11-30T01:45:00Z' },
      { ...base, id: '2', title: 'Kuis transaksi basis data', availability: 'upcoming', attempt: 'unknown',
        opens_at: '2026-12-01T02:00:00Z', closes_text: 'Tuesday, 1 December 2026, 11:00 AM' },
      { ...base, id: '3', title: 'Kuis normalisasi', availability: 'closed', attempt: 'submitted', closes_at: '2026-11-29T13:00:00Z' },
    ],
  };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Tugas dan kuis' });
  const counts = page.getByRole('group', { name: 'Ringkasan tenggat' });
  await expect(counts.getByRole('button', { name: '2 Hari ini' })).toBeVisible();
  await expect(counts.getByRole('button', { name: '0 Lewat tenggat' })).toBeDisabled();
  await expect(counts.getByRole('button', { name: '1 7 hari ke depan' })).toBeVisible(); // The quiz that opens tomorrow.
  await expect(panel.getByText('Sedang dikerjakan')).toBeVisible();
  await expect(panel.getByText('Belum dibuka')).toBeVisible();
  await expect(panel.getByText('Status belum diketahui')).toHaveCount(0);
  await expect(panel.locator('.activity-title')).toHaveText(['Kuis indeks dan kueri', 'Tugas normalisasi', 'Kuis transaksi basis data', 'Kuis normalisasi']);
  await panel.getByRole('button', { name: 'Kuis transaksi basis data' }).click();
  await expect(panel.getByText(/Tuesday, 1 December/)).toBeVisible();
  await panel.getByRole('button', { name: 'Kuis transaksi basis data' }).click();
  await expect(panel.locator('time').first()).toHaveText(/Hari ini 08[.:]45/);
  await expect(panel.getByText('45 menit lagi')).toBeVisible();
  await panel.getByRole('button', { name: 'Kuis indeks dan kueri' }).click();
  await expect(panel.getByRole('link', { name: 'Buka di Moodle' })).toHaveAttribute('href', 'https://lmsslc.polinema.ac.id/mod/quiz/view.php?id=1');
  await expect(panel.getByText('Sedang dibuka')).toBeVisible();
  await expect(panel.getByText(/30 Nov 2026, 08[.:]45 WIB/)).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Buka kuis di Moodle' })).toHaveAttribute('href', 'https://lmsslc.polinema.ac.id/mod/quiz/view.php?id=1');
  await panel.getByRole('button', { name: 'Kuis indeks dan kueri' }).click();
  await expect(page.getByRole('button', { name: 'Tugas normalisasi' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('quizzes.png'), fullPage: true });
  // A submission whose deadline just passed stays visible as a confirmation, apart from the to-do groups.
  const sent = panel.locator('.sent-group');
  await expect(sent.getByRole('heading', { name: /Selesai/ })).toBeVisible();
  await expect(sent.getByRole('button', { name: 'Kuis normalisasi' })).toBeHidden();
  await sent.getByRole('heading', { name: /Selesai/ }).click();
  await sent.getByRole('button', { name: 'Kuis normalisasi' }).click();
  await expect(sent.getByText(/Diperiksa 30 Nov 2026, 08[.:]00 WIB/)).toBeVisible();
  await panel.getByRole('button', { name: 'Semua aktivitas' }).click();
  await expect(panel.locator('.rows').getByText('Sudah dikirim')).toBeVisible();

  data.assignments[0].submission = 'unknown';
  data.quizzes![0].attempt = 'submitted';
  data.courses[0].quiz_scan_complete = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await panel.getByRole('button', { name: 'Perlu dicek' }).click();
  await expect(page.getByRole('status')).toContainText('Data belum lengkap untuk Basis Data');
  await expect(panel.locator('.day-group:not(.sent-group), .overdue').getByRole('button', { name: 'Kuis indeks dan kueri' })).toHaveCount(0);
  await sent.getByRole('heading', { name: /Selesai/ }).click();
  await expect(sent.getByRole('button', { name: 'Kuis indeks dan kueri' })).toBeVisible();
  await expect(page.getByText('Pemeriksaan kuis belum lengkap')).toBeVisible(); // problems open the folded check list
  await panel.getByRole('button', { name: 'Status 1 tugas belum diketahui' }).click();
  await expect(panel.locator('.activity-title')).toHaveText(['Tugas normalisasi']);
  await expect(panel.getByRole('link', { name: 'Cek Tugas normalisasi di Moodle' })).toHaveAttribute('href', /assign\/view\.php\?id=21$/);
});

test('riwayat kosong dan koneksi kedaluwarsa memberi tindakan yang sesuai', async ({ page }) => {
  const data: Snapshot = { account: { connection: 'disconnected', sync: 'idle', last_attempt_at: null, last_complete_at: null }, courses: [], assignments: [] };
  let signedIn = true;
  await page.route('**/api/member', route => route.fulfill({ status: signedIn ? 200 : 401, json: signedIn ? data : {} }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Agenda masih kosong' })).toBeVisible();
  await page.getByRole('button', { name: 'Aktifkan sinkronisasi' }).click();
  await expect(page.getByRole('button', { name: 'Hubungkan akun' })).toBeVisible();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  data.account.connection = 'reconnect';
  data.account.sync = 'failed';
  await page.goto('/');
  await page.getByRole('button', { name: 'Hubungkan kembali' }).click();
  await expect(page.getByText('SIAKAD meminta verifikasi ulang.', { exact: false })).toBeVisible();
  signedIn = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('heading', { name: 'Masuk ke agenda' })).toBeVisible();
});

test('kuliah hari ini tampil di timeline beserta revisi dan status data terakhir', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-11-30T01:00:00Z'));
  const meeting = (weekday: number, starts_at: string, ends_at: string, title: string, code: string, room: string | null = null) =>
    ({ weekday, starts_at, ends_at, code, title, room, lecturer: null, link: null });
  const week = { term: '2026/2027 Ganjil', class_name: 'UJI-1', meetings: [
    meeting(1, '07:00', '07:50', 'Algoritma', 'MK01'),
    meeting(1, '09:30', '11:00', 'Pemrograman Web', 'MK02', 'Lab A'),
    meeting(5, '10:00', '11:50', 'Basis Data', 'MK03'),
  ] };
  const schedule = { week, checked_at: '2026-11-30T00:00:00Z', failed: false };
  const data: Snapshot = { account: { connection: 'connected', sync: 'complete', last_attempt_at: null, last_complete_at: null },
    courses: [], assignments: [], schedule };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.goto('/');
  const today = page.getByRole('region', { name: 'Hari ini' });
  const web = today.locator('.meeting').filter({ hasText: 'Pemrograman Web' });
  await expect(web).toContainText('09:30–11:00 WIB');
  await expect(web).toContainText('Mulai 1 jam lagi');
  await expect(today.locator('.meeting').filter({ hasText: 'Algoritma' })).toContainText('Selesai');
  await expect(today.locator('.timeline > li')).toHaveText([/Algoritma/, /Sekarang 08[.:]00 WIB/, /Pemrograman Web/]);
  await page.screenshot({ path: info.outputPath('schedule.png'), fullPage: true });

  // The whole week has its own page, starting today.
  await today.getByRole('link', { name: 'Lihat jadwal kuliah' }).click();
  await expect(page).toHaveURL(/\?view=jadwal$/);
  await expect(page).toHaveTitle('Jadwal kuliah · Biruscraper');
  const weekPanel = page.getByRole('region', { name: 'Jadwal 7 hari' });
  await expect(weekPanel.getByRole('link', { name: 'Buka jadwal di SIAKAD' })).toHaveAttribute('href',
    'https://siakad.polinema.ac.id/mahasiswa/jadwal/index/gm/akademik');
  await expect(page.getByText('Kelas UJI-1 · 2026/2027 Ganjil')).toBeVisible();
  await expect(weekPanel.getByRole('heading')).toHaveText(['Hari ini Senin, 30 November', 'Jumat 4 Desember']);
  await expect(weekPanel.getByRole('listitem')).toHaveText([/Selesai\s*Algoritma/, /Lab A\s*Pemrograman Web/, /Basis Data/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('schedule-expanded.png'), fullPage: true });

  week.meetings[1] = meeting(1, '10:30', '12:00', 'Pemrograman Web', 'MK02', 'Lab B');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(weekPanel.getByRole('listitem').filter({ hasText: 'Pemrograman Web' })).toHaveText(/10:30–12:00 WIB\s*Lab B/);
  schedule.failed = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(weekPanel.getByText('Pembaruan jadwal gagal.', { exact: false })).toBeVisible();

  await page.getByRole('navigation', { name: 'Menu utama' }).getByRole('link', { name: 'Agenda' }).click();
  await expect(web).toContainText('Lab B');
  await expect(today.getByText('Pembaruan jadwal gagal.', { exact: false })).toBeVisible();
  await expect(web).toContainText('10:30–12:00 WIB');
});

test('masuk, periksa tugas, perbarui, putuskan koneksi dan keluar', async ({ page }, info) => {
  const now = new Date('2026-11-28T02:00:00Z');
  await page.clock.setFixedTime(now);
  const at = now.toISOString();
  const courses: Snapshot['courses'] = [
    ['alg', 'Algoritma dan Pemrograman'], ['bas', 'Basis Data'], ['web', 'Pemrograman Web'], ['mat', 'Matematika Diskrit'],
  ].map(([course_key, name]) => ({ course_key, name, state: 'complete', checked_at: at, last_complete_at: at }));
  const tasks: Task[] = [
    ['1', 'alg', 'Praktikum struktur data', 'not_submitted', '2026-11-28T15:00:00Z'],
    ['2', 'bas', 'Normalisasi basis data', 'draft', '2026-11-29T10:00:00Z'],
    ['3', 'web', 'Laporan praktikum antarmuka', 'not_submitted', '2026-12-01T05:00:00Z'],
    ['4', 'mat', 'Latihan himpunan', 'not_submitted', '2026-11-26T04:00:00Z'],
    ['5', 'alg', 'Analisis algoritma', 'submitted', '2026-11-28T13:00:00Z'],
  ].map(([id, course_key, title, status, due_at]) => ({ id, course_key, title, submission: status as Task['submission'],
    due_text: due_at, due_at, checked_at: at, grading_text: 'Not graded' }));
  const data: Snapshot = { courses, assignments: tasks, account: { connection: 'connected', sync: 'complete', last_complete_at: at, last_attempt_at: at } };
  let signedIn = false;
  let refreshes = 0;
  await page.route('**/api/member', async route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ status: signedIn ? 200 : 401, json: signedIn ? data : {} });
    const input = req.postDataJSON();
    if (input.action === 'login') { expect(input.autoSync).toBe(true); signedIn = true; }
    if (input.action === 'refresh') data.account.sync = 'queued';
    if (input.action === 'disconnect') data.account.connection = 'disconnected';
    if (input.action === 'logout') signedIn = false;
    return route.fulfill({ json: { ok: true } });
  });
  let finishWorker: () => void;
  const workerMayFinish = new Promise<void>(resolve => { finishWorker = resolve; });
  await page.route('**/api/member-sync', async route => {
    await workerMayFinish;
    refreshes++; data.account.sync = 'partial'; data.courses[1].state = 'partial';
    await route.fulfill({ json: { status: 'partial' } });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Masuk dengan SIAKAD' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('login.png'), fullPage: true });
  await expect(page.getByText('Tanpa izin ini, agenda tidak akan terisi.', { exact: false })).toBeVisible();
  await page.getByRole('textbox', { name: 'NIM' }).fill('123456');
  await page.locator('input[name=password]').fill('contoh');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Masuk dengan SIAKAD' }).click();
  await expect(page.getByRole('heading', { name: 'Hari ini' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Ringkasan tenggat' }).getByRole('button')).toHaveText([/1\s*Lewat tenggat/, /1\s*Hari ini/, /2\s*7 hari ke depan/]);
  await expect(page.getByRole('button', { name: 'Latihan himpunan' })).toBeVisible(); // Slipped two days ago, so the list is open.
  // The nearest deadline appears once: in its card, not again under "Hari ini".
  await expect(page.getByRole('button', { name: 'Praktikum struktur data' })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Tenggat terdekat' })).toContainText('Praktikum struktur data');
  await expect(page.getByText('Belum dinilai')).toHaveCount(0);
  await expect(page.locator('time').filter({ hasText: /^Besok 17[.:]00$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Praktikum struktur data' }).click();
  await expect(page.getByText(/Tenggat 28 Nov 2026, 22[.:]00 WIB · Belum dinilai/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Buka di Moodle' })).toHaveAttribute('href', 'https://lmsslc.polinema.ac.id/mod/assign/view.php?id=1');
  await page.getByRole('button', { name: 'Praktikum struktur data' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('agenda.png'), fullPage: true });
  await page.getByRole('button', { name: 'Semua aktivitas' }).click();
  await page.getByLabel('Cari judul aktivitas').fill('Analisis');
  await expect(page.getByText('Sudah dikirim', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Perbarui sekarang' }).click();
  try {
    await expect(page.getByRole('status')).toHaveText('Menunggu giliran.');
  } finally {
    finishWorker!();
  }
  await expect(page.getByRole('status')).toContainText('Sebagian data tertunda');
  expect(refreshes).toBe(1);
  await page.getByRole('link', { name: 'Akun', exact: true }).click();
  await expect(page.getByText('Terhubung', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'SIAKAD' }).click();
  await page.getByRole('button', { name: 'Putuskan koneksi', exact: true }).click();
  await page.getByRole('button', { name: 'Ya, putuskan koneksi' }).click();
  await expect(page.getByRole('button', { name: 'Hubungkan akun' })).toBeVisible();
  await page.getByRole('button', { name: 'Keluar' }).click();
  await page.getByRole('button', { name: 'Ya, keluar' }).click();
  await expect(page.getByRole('heading', { name: 'Masuk ke agenda' })).toBeVisible();
});

test('formulir masuk menandai kolom yang salah tanpa menghapus isinya', async ({ page }) => {
  await page.route('**/api/member', route => route.request().method() === 'GET'
    ? route.fulfill({ status: 401, json: {} }) : route.abort());
  await page.goto('/');
  const nim = page.getByRole('textbox', { name: 'NIM' });
  const password = page.locator('input[name=password]');
  const submit = page.getByRole('button', { name: 'Masuk dengan SIAKAD' });
  await expect(page).toHaveTitle('Masuk · Biruscraper');
  await submit.click();
  await expect(nim).toBeFocused();
  await expect(nim).toHaveAccessibleDescription('Masukkan NIM.');
  await expect(password).toHaveAccessibleDescription('Masukkan kata sandi SIAKAD.');
  await nim.fill('2341 abc');
  await expect(nim).not.toHaveAttribute('aria-invalid');
  await password.fill('contoh');
  await submit.click();
  await expect(nim).toHaveAccessibleDescription('NIM hanya berisi angka, tanpa spasi atau huruf.');
  await expect(nim).toHaveValue('2341 abc');
  await expect(password).toHaveValue('contoh');
  await expect(password).not.toHaveAttribute('aria-invalid');
});
