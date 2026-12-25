import { ArrowUpRight } from 'lucide-react';
import type { Meeting } from '../../src/schedule.ts';
import { countdown, courseTones, nextMeeting, stamp, weekAhead, type CourseTones, type ScheduleSnapshot, type Snapshot } from './model';
import { AcademicCalendar, calendarNote } from './academic-calendar';
import { CourseDot } from './course-dot';
import { useNow } from './use-now';

const scheduleUrl = 'https://siakad.polinema.ac.id/mahasiswa/jadwal/index/gm/akademik';
const dayFormat = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long' });
const dayName = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long' });
const hours = (meeting: Meeting) => meeting.starts_at + '–' + meeting.ends_at + ' WIB';

// A class on today's timeline, shown between tasks and quizzes in time order. A finished class shrinks to its name and time;
// the lecturer is on the schedule page.
export function MeetingRow({ meeting, start, end, now, tone }: { meeting: Meeting; start: number; end: number; now: number; tone?: number }) {
  const phase = end <= now ? 'past' : start <= now ? 'live' : 'ahead';
  return <li className={'task meeting ' + phase}>
    <div><strong className="meeting-title">{meeting.title}</strong>
      {phase !== 'past' && <small><CourseDot tone={tone}/>Kuliah{meeting.room && ' · ' + meeting.room}</small>}</div>
    <div className="deadline"><span className="meeting-time">{hours(meeting)}</span>
      <small>{phase === 'past' ? 'Selesai' : phase === 'live' ? 'Sedang berlangsung' : 'Mulai ' + countdown(start - now)}</small></div>
    <div>{meeting.link && phase !== 'past' && <a className="meeting-link" href={meeting.link} target="_blank" rel="noreferrer">
      Buka kelas <ArrowUpRight size={14} aria-hidden="true"/></a>}</div>
  </li>;
}

// Next class on a later day, plus schedule freshness, under today's timeline.
export function ScheduleNote({ schedule, now, connected, working, tones, freshnessOnly }: {
  schedule?: ScheduleSnapshot | null; now: number; connected: boolean; working: boolean; tones?: CourseTones; freshnessOnly?: boolean;
}) {
  const week = schedule?.week;
  const next = week && nextMeeting(week.meetings, now);
  const noSchedule = week ? 'SIAKAD menampilkan jadwal kosong.' : working ? 'Jadwal akan muncul setelah diperiksa.'
    : schedule?.failed ? 'Jadwal SIAKAD belum berhasil dibaca.' : connected ? 'Perbarui agenda untuk mengambil jadwal dari SIAKAD.'
      : 'Aktifkan sinkronisasi untuk mengambil jadwal dari SIAKAD.';
  return <div className="schedule-note">
    {next ? next.daysAway > 0 && !freshnessOnly && <p className="next-class">Kuliah berikutnya <strong><CourseDot tone={tones?.title(next.meeting.title)}/>{next.meeting.title}</strong>
      {' · ' + (next.daysAway === 1 ? 'Besok' : dayFormat.format(next.start)) + ', ' + hours(next.meeting)}
      {next.meeting.room && ' · ' + next.meeting.room}</p> : <p>{noSchedule}</p>}
    {week && schedule.checked_at && (schedule.failed || !connected) && <p className="schedule-stale">
      {schedule.failed ? 'Pembaruan jadwal gagal.' : 'Sinkronisasi jadwal berhenti.'} Data terakhir diperiksa {stamp(schedule.checked_at)}.
    </p>}
  </div>;
}

// The timetable as the coming seven days, today first, so "what is next" is always at the top.
export function SchedulePage({ snapshot, openSettings }: { snapshot: Snapshot; openSettings: () => void }) {
  const now = useNow();
  const { schedule, account } = snapshot;
  const week = schedule?.week;
  const tones = courseTones(snapshot.courses);
  const connected = account.connection === 'connected';
  return <div className="agenda schedule-page">
    <div className="page-heading"><div><h1>Jadwal kuliah</h1>
      {week && <p>Kelas {week.class_name} · {week.term}</p>}</div></div>
    <section aria-label="Jadwal 7 hari">
      {!!week?.meetings.length && <div className="week">{weekAhead(week.meetings, now).map(({ daysAway, at, date, meetings }) => {
        const occasion = calendarNote(date);
        return <section key={date} className={'week-day' + (daysAway ? '' : ' now')} aria-labelledby={'day-' + date}>
          <h2 id={'day-' + date}>{daysAway === 0 ? 'Hari ini' : daysAway === 1 ? 'Besok' : dayName.format(at)} <small>{(daysAway < 2 ? dayFormat : shortDate).format(at)}</small></h2>
          {occasion && <p className="occasion">{occasion}</p>}
          {meetings.length ? <ul>{meetings.map(({ meeting, start, end }) => {
            const phase = end <= now ? 'past' : start <= now ? 'live' : 'ahead';
            return <li key={meeting.code + '-' + meeting.starts_at} className={phase}>
              <div className="week-when"><span className="week-time">{hours(meeting)}</span>{meeting.room && <span>{meeting.room}</span>}
                {phase !== 'ahead' && <small>{phase === 'live' ? 'Sedang berlangsung' : 'Selesai'}</small>}</div>
              <strong><CourseDot tone={tones.title(meeting.title)}/>{meeting.title}</strong>
              {meeting.lecturer && <p>{meeting.lecturer}</p>}
              {meeting.link && <a className="meeting-link" href={meeting.link} target="_blank" rel="noreferrer">Buka kelas <ArrowUpRight size={14} aria-hidden="true"/></a>}
            </li>;
          })}</ul> : <p>Tidak ada kuliah.</p>}
        </section>;
      })}</div>}
      <ScheduleNote schedule={schedule} now={now} connected={connected} working={account.sync === 'running' || account.sync === 'queued'} freshnessOnly/>
      {!connected && <button type="button" onClick={openSettings}>Buka pengaturan akun</button>}
      <a className="schedule-source" href={scheduleUrl} target="_blank" rel="noreferrer">Buka jadwal di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/></a>
    </section>
    <AcademicCalendar now={now}/>
  </div>;
}
