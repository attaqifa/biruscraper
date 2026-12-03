import type { Meeting } from './schedule.ts';
import { clip, itemLink, left, stamp, states, type Reminder } from './telegram.ts';

// What birus_telegram_digest returns for a linked chat: unsubmitted deadlines in the next seven days and the weekly schedule.
export type DigestItem = { item: string; title: string; course: string; dueAt: string; state: Reminder['state']; checkedAt: string };
export type Digest = { linkedAt: string; connection: 'connected' | 'reconnect' | 'disconnected';
  sync: 'idle' | 'queued' | 'running' | 'complete' | 'partial' | 'failed'; lastCompleteAt: string | null;
  schedule: { meetings: Meeting[]; checkedAt: string } | null; items: DigestItem[] };
export type DigestCommand = 'tugas' | 'hariini' | 'besok' | 'status';

const dayMs = 86_400_000;
const wibOffset = 7 * 3_600_000;
const wibDay = (ms: number) => Math.floor((ms + wibOffset) / dayMs);
const weekday = (day: number) => (new Date(day * dayMs).getUTCDay() + 6) % 7 + 1;
const dayName = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long' });
const time = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const kindOf = (item: DigestItem) => item.item.startsWith('quiz:') ? 'Kuis' : 'Tugas';
const syncLabels = { idle: 'menunggu pembaruan pertama', queued: 'menunggu giliran', running: 'sedang berjalan',
  complete: 'selesai', partial: 'sebagian data tertunda', failed: 'terhenti' };

// Telegram rejects messages over 4096 characters; deadlines that do not fit are counted instead.
function fit(head: string[], blocks: string[], foot: string[]) {
  const shown: string[] = [];
  const size = () => [...head, ...shown, ...foot].join('\n\n').length;
  for (const block of blocks) {
    shown.push(block);
    if (size() > 3_900) { shown.pop(); break; }
  }
  const hidden = blocks.length - shown.length;
  if (hidden) shown.push(`…dan ${hidden} tenggat lainnya. Lihat semuanya di Biruscraper.`);
  return [...head, ...shown, ...foot].join('\n\n');
}

// Item times are when Moodle was last read; a stale or stopped sync is said out loud instead of implied.
function freshness(digest: Digest, items: DigestItem[]) {
  const oldest = items.map(item => item.checkedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? digest.lastCompleteAt;
  const line = oldest ? `Status tugas per ${stamp(oldest)}.` : 'Data tugas belum pernah diperbarui.';
  if (digest.connection === 'reconnect') return line + ' SIAKAD meminta verifikasi ulang di Biruscraper → Akun, jadi data bisa usang.';
  if (digest.connection === 'disconnected') return line + ' Sinkronisasi belum diizinkan di Biruscraper → Akun, jadi data tidak diperbarui otomatis.';
  return line;
}

function deadlines(digest: Digest, now: number) {
  const items = digest.items;
  if (!items.length) return fit(['Tidak ada tugas atau kuis yang belum dikirim dalam 7 hari ke depan.'], [], [freshness(digest, items)]);
  return fit([items.length + ' tenggat dalam 7 hari ke depan'], items.map(item => [clip(item.title, 200),
    kindOf(item) + ' · ' + clip(item.course, 120),
    (kindOf(item) === 'Kuis' ? 'Ditutup ' : 'Tenggat ') + stamp(item.dueAt) + ' · ' + left(Date.parse(item.dueAt) - now),
    states[item.state], itemLink(item.item)].join('\n')), [freshness(digest, items)]);
}

function day(digest: Digest, now: number, offset: 0 | 1) {
  const target = wibDay(now) + offset;
  const title = (offset ? 'Besok' : 'Hari ini') + ', ' + dayName.format(new Date(now + offset * dayMs));
  const meetings = digest.schedule?.meetings.filter(meeting => meeting.weekday === weekday(target)) ?? [];
  const lessons = ['Kuliah', ...!digest.schedule ? ['Jadwal kuliah belum tersedia.'] : !meetings.length ? ['Tidak ada kuliah.']
    : meetings.map(meeting => meeting.starts_at.replace(':', '.') + '–' + meeting.ends_at.replace(':', '.') + ' ' + clip(meeting.title, 120)
      + (meeting.room ? ' · ' + clip(meeting.room, 60) : '') + (meeting.link ? '\n' + meeting.link : ''))].join('\n');
  const items = digest.items.filter(item => wibDay(Date.parse(item.dueAt)) === target);
  const due = items.map((item, index) => (index ? '' : 'Tenggat\n') + [clip(item.title, 200), kindOf(item) + ' · '
    + clip(item.course, 120) + ' · ' + time.format(new Date(item.dueAt)) + ' WIB · ' + states[item.state], itemLink(item.item)].join('\n'));
  const foot = (digest.schedule ? `Jadwal per ${stamp(digest.schedule.checkedAt)}. ` : '') + freshness(digest, items);
  return fit([title, lessons, ...due.length ? [] : ['Tenggat\nTidak ada tenggat tugas atau kuis yang belum dikirim.']], due, [foot]);
}

function status(digest: Digest) {
  const account = digest.connection === 'connected' ? 'terhubung, data diperbarui otomatis'
    : digest.connection === 'reconnect' ? 'SIAKAD meminta verifikasi ulang. Masukkan akun yang sama di Biruscraper → Akun'
      : 'sinkronisasi belum diizinkan, jadi data tidak diperbarui otomatis. Aktifkan di Biruscraper → Akun';
  return ['Status Biruscraper', [
    'Akun SIAKAD: ' + account + '.',
    'Pembaruan data: ' + syncLabels[digest.sync] + (digest.lastCompleteAt ? ', terakhir lengkap ' + stamp(digest.lastCompleteAt) : ', belum pernah lengkap') + '.',
    'Jadwal kuliah: ' + (digest.schedule ? 'per ' + stamp(digest.schedule.checkedAt) : 'belum tersedia') + '.',
    'Tenggat 7 hari ke depan: ' + (digest.items.length ? digest.items.length + ' belum dikirim (ketik /tugas)' : 'tidak ada yang belum dikirim') + '.',
    'Pengingat Telegram: aktif sejak ' + stamp(digest.linkedAt) + ', dikirim 24 jam dan 3 jam sebelum tenggat.',
  ].join('\n'), 'Ketik /stop untuk menghentikan pengingat.'].join('\n\n');
}

// Plain text, like the reminders: titles, rooms and links come from Moodle and SIAKAD and must not be read as markup.
export function digestText(command: DigestCommand, digest: Digest, now: number) {
  if (command === 'tugas') return deadlines(digest, now);
  if (command === 'status') return status(digest);
  return day(digest, now, command === 'besok' ? 1 : 0);
}
