import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { telegramApi } from '../api/telegram.ts';
import { telegramLinkApi } from '../api/telegram-link.ts';
import { reminderText, sendTelegramReminders, type Reminder } from '../src/telegram.ts';
import { digestText, type Digest } from '../src/telegram-commands.ts';

const secret = 'w'.repeat(40);
const botToken = '123456789:' + 'A'.repeat(35);
const env = { BIRUS_CAMPUS_LOGIN_ENABLED: '1', BIRUS_TELEGRAM_ENABLED: '1', SUPABASE_URL: 'https://project.example.test',
  SUPABASE_SECRET_KEY: 'sb_secret_test', TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_BOT_USERNAME: 'BiruTestBot',
  TELEGRAM_WEBHOOK_SECRET: secret };
const site = 'https://birus.example.test';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const code = 'c'.repeat(43);

function database(answers: Record<string, unknown>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.replace('/rest/v1/rpc/birus_', '');
    calls.push({ name, args: JSON.parse(String(init?.body)) });
    if (!(name in answers)) return new Response(null, { status: 404 });
    return Response.json(answers[name]);
  };
  return { calls, transport };
}

const update = (text: string, type = 'private', header: string | null = secret) => new Request(`${site}/api/telegram`, {
  method: 'POST', headers: header === null ? {} : { 'X-Telegram-Bot-Api-Secret-Token': header },
  body: JSON.stringify({ update_id: 1, message: { message_id: 2, chat: { id: 777, type }, text } }),
});

test('webhook Telegram menolak secret yang salah tanpa menghubungi database', async () => {
  const db = database({});
  const api = telegramApi(env, db.transport);
  for (const header of [null, '', 'x'.repeat(40), secret + 'x']) assert.equal((await api(update('/stop', 'private', header))).status, 401);
  assert.equal((await api(new Request(`${site}/api/telegram`))).status, 405);
  assert.equal((await telegramApi({ ...env, BIRUS_TELEGRAM_ENABLED: '0' }, db.transport)(update('/stop'))).status, 404);
  assert.equal((await telegramApi({ ...env, TELEGRAM_WEBHOOK_SECRET: 'short' }, db.transport)(update('/stop', 'private', 'short'))).status, 401);
  assert.equal(db.calls.length, 0);
});

test('/start menautkan chat dengan hash kode sekali pakai dan membalas lewat respons webhook', async () => {
  const db = database({ telegram_link: true });
  const response = await telegramApi(env, db.transport)(update(`/start ${code}`));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.method, 'sendMessage');
  assert.equal(body.chat_id, 777);
  assert.match(body.text, /^Terhubung\./);
  assert.deepEqual(db.calls, [{ name: 'telegram_link', args: { p_code_hash: sha(code), p_chat_id: 777 } }]);
  assert.ok(!JSON.stringify(db.calls).includes(code));

  const expired = await (await telegramApi(env, database({ telegram_link: false }).transport)(update(`/start@BiruTestBot ${code}`))).json();
  assert.match(expired.text, /kedaluwarsa/);
});

test('webhook mengabaikan grup dan pesan rusak, dan memberi bantuan untuk kode yang tidak valid', async () => {
  const db = database({});
  const api = telegramApi(env, db.transport);
  const group = await api(update(`/start ${code}`, 'group'));
  assert.equal(group.status, 200);
  assert.equal(await group.text(), '');
  const broken = await api(new Request(`${site}/api/telegram`, { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: '{' }));
  assert.equal(broken.status, 200);
  assert.match((await (await api(update('/start bukan-kode'))).json()).text, /kedaluwarsa/);
  assert.match((await (await api(update('halo'))).json()).text, /Hubungkan Telegram/);
  assert.equal(db.calls.length, 0);
});

test('/stop melupakan chat, dan gangguan database tetap dijawab 200 agar Telegram tidak mengulang', async () => {
  const db = database({ telegram_forget_chat: true });
  const stopped = await (await telegramApi(env, db.transport)(update('/stop'))).json();
  assert.match(stopped.text, /dihentikan/);
  assert.deepEqual(db.calls, [{ name: 'telegram_forget_chat', args: { p_chat_id: 777 } }]);
  const down = await telegramApi(env, database({}).transport)(update('/stop'));
  assert.equal(down.status, 200);
  assert.match((await down.json()).text, /tidak bisa dihubungi/);
});

const linkRequest = (body?: object, origin = site) => new Request(`${site}/api/telegram-link`, {
  method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  headers: { Cookie: `__Host-birus_session=${'s'.repeat(43)}`, Origin: origin, 'Content-Type': 'application/json' },
});

test('tautan bot dibuat dari sesi dasbor dan hanya hash kodenya yang disimpan', async () => {
  const db = database({ telegram_link_code: { expiresAt: '2026-12-03T10:10:00Z' } });
  const api = telegramLinkApi(env, db.transport);
  assert.equal((await api(linkRequest({ action: 'start' }, 'https://evil.example'))).status, 403);
  assert.equal((await api(linkRequest({ action: 'start', extra: 1 }))).status, 400);
  assert.equal((await api(new Request(`${site}/api/telegram-link`))).status, 401);
  const response = await api(linkRequest({ action: 'start' }));
  assert.equal(response.status, 201);
  const { url, expiresAt } = await response.json();
  const issued = /^https:\/\/t\.me\/BiruTestBot\?start=([A-Za-z0-9_-]{43})$/.exec(url)?.[1];
  assert.ok(issued);
  assert.equal(expiresAt, '2026-12-03T10:10:00Z');
  assert.deepEqual(db.calls, [{ name: 'telegram_link_code', args: { p_session_hash: sha('s'.repeat(43)), p_code_hash: sha(issued) } }]);

  assert.equal((await telegramLinkApi({ ...env, TELEGRAM_BOT_USERNAME: 'bukan bot' }, db.transport)(linkRequest({ action: 'start' }))).status, 503);
  assert.equal((await telegramLinkApi({ ...env, BIRUS_TELEGRAM_ENABLED: '0' }, db.transport)(linkRequest())).status, 404);
});

test('status dan pemutusan Telegram mengikuti sesi dasbor', async () => {
  const db = database({ telegram_status: { linkedAt: '2026-12-03T09:00:00Z' }, telegram_unlink: true });
  const api = telegramLinkApi(env, db.transport);
  assert.deepEqual(await (await api(linkRequest())).json(), { linkedAt: '2026-12-03T09:00:00Z', bot: 'BiruTestBot' });
  assert.equal((await api(linkRequest({ action: 'unlink' }))).status, 204);
  assert.equal((await telegramLinkApi(env, database({ telegram_status: null }).transport)(linkRequest())).status, 401);
});

const now = Date.parse('2026-12-03T10:00:00Z');
const reminder = (chatId: number, item: string, extra: Partial<Reminder> = {}): Reminder => ({ userId: 'user-' + chatId, chatId, item,
  title: 'Laporan Praktikum', course: 'Basis Data', dueAt: '2026-12-03T12:30:00Z', reminder: '3h', state: 'not_submitted',
  checkedAt: '2026-12-03T09:45:00Z', ...extra });

test('pesan pengingat berupa teks biasa berisi tenggat WIB, sisa waktu, status, dan tautan Moodle', () => {
  const single = reminderText([reminder(1, 'assign:42', { title: 'Laporan <b>Praktikum</b>' })], now);
  assert.equal(single, ['Tenggat 2 jam 30 menit lagi', '', 'Laporan <b>Praktikum</b>', 'Tugas · Basis Data',
    'Tenggat Kam, 3 Des, 19.30 WIB', 'Belum dikirim', 'https://lmsslc.polinema.ac.id/mod/assign/view.php?id=42', '',
    'Status per Kam, 3 Des, 16.45 WIB. Ketik /stop untuk menghentikan pengingat.'].join('\n'));
  const both = reminderText([reminder(1, 'assign:42'), reminder(1, 'quiz:7',
    { dueAt: '2026-12-04T08:00:00Z', reminder: '24h', state: 'in_progress', checkedAt: '2026-12-03T08:00:00Z' })], now);
  assert.match(both, /^2 tenggat dalam 24 jam\n/);
  assert.match(both, /Kuis · Basis Data\nDitutup Jum, 4 Des, 15\.00 WIB · 22 jam lagi\nSedang dikerjakan\nhttps:\/\/lmsslc\.polinema\.ac\.id\/mod\/quiz\/view\.php\?id=7/);
  assert.match(both, /Status per Kam, 3 Des, 15\.00 WIB\./);
});

test('pengiriman pengingat menggabungkan per chat, melupakan chat yang memblokir bot, dan melepas klaim yang gagal sementara', async () => {
  const claimed = [reminder(111, 'assign:42'), reminder(111, 'quiz:7', { reminder: '24h', dueAt: '2026-12-04T08:00:00Z' }),
    reminder(222, 'assign:43'), reminder(333, 'assign:44'), reminder(444, 'assign:45'), reminder(555, 'assign:46')];
  const db = database({ telegram_claim_reminders: claimed, telegram_forget_chat: true, telegram_release_reminder: true });
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const answers: Record<number, number> = { 111: 200, 222: 403, 333: 500, 444: 429 };
  const telegram: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body));
    sent.push({ url: String(input), body });
    return Response.json({ ok: answers[body.chat_id] === 200 }, { status: answers[body.chat_id] ?? 200 });
  };

  const run = await sendTelegramReminders(env, db.transport, telegram, () => now);
  assert.deepEqual(run, { enabled: true, sent: 2, retry: 3, gone: 1, failed: 0 });
  assert.deepEqual(sent.map(call => call.body.chat_id), [111, 222, 333, 444]);
  assert.equal(sent[0].url, `https://api.telegram.org/bot${botToken}/sendMessage`);
  assert.equal(sent[0].body.parse_mode, undefined);
  assert.match(String(sent[0].body.text), /^2 tenggat dalam 24 jam/);
  assert.deepEqual(db.calls[0], { name: 'telegram_claim_reminders', args: { p_limit: 40 } });
  assert.deepEqual(db.calls.filter(call => call.name === 'telegram_forget_chat').map(call => call.args), [{ p_chat_id: 222 }]);
  assert.deepEqual(db.calls.filter(call => call.name === 'telegram_release_reminder').map(call => call.args.p_item),
    ['assign:44', 'assign:45', 'assign:46']);
  assert.ok(!JSON.stringify(db.calls).includes(botToken));
});

const digest: Digest = { linkedAt: '2026-12-03T03:02:00Z', connection: 'connected', sync: 'complete', lastCompleteAt: '2026-12-03T09:30:00Z',
  schedule: { checkedAt: '2026-12-03T00:00:00Z', meetings: [
    { weekday: 4, starts_at: '07:00', ends_at: '09:30', code: 'RTI1', title: 'Basis Data', lecturer: null, room: 'LPR 1', link: null },
    { weekday: 5, starts_at: '13:00', ends_at: '15:30', code: 'RTI2', title: 'Pemrograman Web', lecturer: null, room: null, link: 'https://meet.example/abc' }] },
  items: [
    { item: 'assign:42', title: 'Laporan Praktikum', course: 'Basis Data', dueAt: '2026-12-03T12:30:00Z', state: 'not_submitted', checkedAt: '2026-12-03T09:45:00Z' },
    { item: 'quiz:7', title: 'Kuis 3', course: 'Pemrograman Web', dueAt: '2026-12-03T17:30:00Z', state: 'in_progress', checkedAt: '2026-12-03T08:00:00Z' },
    { item: 'assign:43', title: 'Proposal', course: 'Basis Data', dueAt: '2026-12-08T16:59:00Z', state: 'draft', checkedAt: '2026-12-03T09:45:00Z' }] };

test('/tugas dan /status dijawab dari data chat yang tertaut, dan chat yang belum tertaut diberi cara menghubungkan', async () => {
  const db = database({ telegram_digest: digest });
  const api = telegramApi(env, db.transport, () => now);
  const body = await (await api(update('/tugas@BiruTestBot'))).json();
  assert.deepEqual(db.calls, [{ name: 'telegram_digest', args: { p_chat_id: 777 } }]);
  assert.deepEqual(body.link_preview_options, { is_disabled: true });
  assert.equal(body.text, digestText('tugas', digest, now));
  assert.match((await (await api(update('/status'))).json()).text, /^Status Biruscraper\n/);

  const stranger = await (await telegramApi(env, database({ telegram_digest: null }).transport)(update('/hariini'))).json();
  assert.match(stranger.text, /^Chat ini belum terhubung.*\n\nUntuk menghubungkan/s);
  assert.match((await (await api(update('/help'))).json()).text, /\/tugas – tenggat 7 hari ke depan\n\/hariini/);
  const down = await telegramApi(env, database({}).transport)(update('/besok'));
  assert.equal(down.status, 200);
  assert.match((await down.json()).text, /tidak bisa dihubungi/);
});

test('/tugas mendaftar tenggat 7 hari dengan sisa waktu, dan status paling lama yang menentukan', () => {
  assert.equal(digestText('tugas', digest, now), ['3 tenggat dalam 7 hari ke depan',
    'Laporan Praktikum\nTugas · Basis Data\nTenggat Kam, 3 Des, 19.30 WIB · 2 jam 30 menit lagi\nBelum dikirim\nhttps://lmsslc.polinema.ac.id/mod/assign/view.php?id=42',
    'Kuis 3\nKuis · Pemrograman Web\nDitutup Jum, 4 Des, 00.30 WIB · 7 jam 30 menit lagi\nSedang dikerjakan\nhttps://lmsslc.polinema.ac.id/mod/quiz/view.php?id=7',
    'Proposal\nTugas · Basis Data\nTenggat Sel, 8 Des, 23.59 WIB · 5 hari 6 jam lagi\nMasih draf\nhttps://lmsslc.polinema.ac.id/mod/assign/view.php?id=43',
    'Status tugas per Kam, 3 Des, 15.00 WIB.'].join('\n\n'));
  const empty = digestText('tugas', { ...digest, items: [], connection: 'reconnect' }, now);
  assert.equal(empty, 'Tidak ada tugas atau kuis yang belum dikirim dalam 7 hari ke depan.\n\nStatus tugas per Kam, 3 Des, 16.30 WIB. '
    + 'SIAKAD meminta verifikasi ulang di Biruscraper → Akun, jadi data bisa usang.');
});

test('/hariini dan /besok memisahkan hari menurut WIB, termasuk tenggat lewat tengah malam', () => {
  assert.equal(digestText('hariini', digest, now), ['Hari ini, Kamis, 3 Desember', 'Kuliah\n07.00–09.30 Basis Data · LPR 1',
    'Tenggat\nLaporan Praktikum\nTugas · Basis Data · 19.30 WIB · Belum dikirim\nhttps://lmsslc.polinema.ac.id/mod/assign/view.php?id=42',
    'Jadwal per Kam, 3 Des, 07.00 WIB. Status tugas per Kam, 3 Des, 16.45 WIB.'].join('\n\n'));
  assert.equal(digestText('besok', digest, now), ['Besok, Jumat, 4 Desember', 'Kuliah\n13.00–15.30 Pemrograman Web\nhttps://meet.example/abc',
    'Tenggat\nKuis 3\nKuis · Pemrograman Web · 00.30 WIB · Sedang dikerjakan\nhttps://lmsslc.polinema.ac.id/mod/quiz/view.php?id=7',
    'Jadwal per Kam, 3 Des, 07.00 WIB. Status tugas per Kam, 3 Des, 15.00 WIB.'].join('\n\n'));
  // 17.30 UTC on Thursday is 00.30 WIB on Friday: "hari ini" follows WIB, not UTC.
  const late = digestText('hariini', { ...digest, schedule: null, items: [], connection: 'disconnected', lastCompleteAt: null },
    Date.parse('2026-12-03T17:30:00Z'));
  assert.equal(late, ['Hari ini, Jumat, 4 Desember', 'Kuliah\nJadwal kuliah belum tersedia.',
    'Tenggat\nTidak ada tenggat tugas atau kuis yang belum dikirim.', 'Data tugas belum pernah diperbarui. '
    + 'Sinkronisasi belum diizinkan di Biruscraper → Akun, jadi data tidak diperbarui otomatis.'].join('\n\n'));
});

test('/status merangkum akun, pembaruan, jadwal, tenggat, dan pengingat', () => {
  assert.equal(digestText('status', digest, now), ['Status Biruscraper', ['Akun SIAKAD: terhubung, data diperbarui otomatis.',
    'Pembaruan data: selesai, terakhir lengkap Kam, 3 Des, 16.30 WIB.', 'Jadwal kuliah: per Kam, 3 Des, 07.00 WIB.',
    'Tenggat 7 hari ke depan: 3 belum dikirim (ketik /tugas).',
    'Pengingat Telegram: aktif sejak Kam, 3 Des, 10.02 WIB, dikirim 24 jam dan 3 jam sebelum tenggat.'].join('\n'),
  'Ketik /stop untuk menghentikan pengingat.'].join('\n\n'));
  assert.match(digestText('status', { ...digest, sync: 'idle', lastCompleteAt: null, schedule: null, items: [] }, now),
    /menunggu pembaruan pertama, belum pernah lengkap\.\nJadwal kuliah: belum tersedia\.\nTenggat 7 hari ke depan: tidak ada yang belum dikirim\./);
});

test('daftar tenggat yang panjang dipotong di bawah batas 4096 karakter Telegram', () => {
  const items = Array.from({ length: 40 }, (_, index) => ({ ...digest.items[0], item: 'assign:' + (100 + index), title: 'T'.repeat(300) }));
  const text = digestText('tugas', { ...digest, items }, now);
  assert.ok(text.length <= 4096);
  assert.match(text, /\n\n…dan \d+ tenggat lainnya\. Lihat semuanya di Biruscraper\.\n\nStatus tugas per /);
  assert.ok(!text.includes('T'.repeat(200)));
});

test('pengingat nonaktif tidak menghubungi apa pun, dan token bot yang rusak menghentikan pengiriman', async () => {
  const unexpected: typeof fetch = async () => { throw new Error('Unexpected outbound request'); };
  assert.deepEqual(await sendTelegramReminders({ ...env, BIRUS_TELEGRAM_ENABLED: '0' }, unexpected, unexpected),
    { enabled: false, sent: 0, retry: 0, gone: 0, failed: 0 });
  await assert.rejects(sendTelegramReminders({ ...env, TELEGRAM_BOT_TOKEN: 'bukan-token' }, unexpected, unexpected));
});
