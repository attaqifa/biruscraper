import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { Meeting } from '../../src/schedule.ts';
import { countdown, nextMeeting, stamp, weekdays, type CourseTones, type ScheduleSnapshot } from './model';
import { CourseDot } from './course-dot';

const scheduleUrl = 'https://siakad.polinema.ac.id/mahasiswa/jadwal/index/gm/akademik';
const dayFormat = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long' });
const hours = (meeting: Meeting) => meeting.starts_at + '–' + meeting.ends_at + ' WIB';

function MeetingDetails({ meeting }: { meeting: Meeting }) {
  const location = [meeting.room, meeting.lecturer].filter(Boolean).join(' · ');
  return <>
    {location && <p>{location}</p>}
    {meeting.link && <a href={meeting.link} target="_blank" rel="noreferrer">Buka kelas <ArrowUpRight size={14} aria-hidden="true"/></a>}
  </>;
}

// A class on today's timeline, shown between tasks and quizzes in time order.
export function MeetingRow({ meeting, start, end, now, tone }: { meeting: Meeting; start: number; end: number; now: number; tone?: number }) {
  const phase = end <= now ? 'past' : start <= now ? 'live' : 'ahead';
  const location = [meeting.room, meeting.lecturer].filter(Boolean).join(' · ');
  return <li className={'task meeting ' + phase}>
    <div><strong className="meeting-title">{meeting.title}</strong>
      <small><CourseDot tone={tone}/>Kuliah{location && ' · ' + location}</small></div>
    <div className="deadline"><span className="meeting-time">{hours(meeting)}</span>
      <small>{phase === 'past' ? 'Selesai' : phase === 'live' ? 'Sedang berlangsung' : 'Mulai ' + countdown(start - now)}</small></div>
    <div>{meeting.link && phase !== 'past' && <a className="meeting-link" href={meeting.link} target="_blank" rel="noreferrer">
      Buka kelas <ArrowUpRight size={14} aria-hidden="true"/></a>}</div>
  </li>;
}

// Next class on a later day, plus schedule freshness, under today's timeline.
export function ScheduleNote({ schedule, now, connected, working, tones }: {
  schedule?: ScheduleSnapshot | null; now: number; connected: boolean; working: boolean; tones?: CourseTones;
}) {
  const week = schedule?.week;
  const next = week && nextMeeting(week.meetings, now);
  const noSchedule = week ? 'SIAKAD menampilkan jadwal kosong.' : working ? 'Jadwal akan muncul setelah diperiksa.'
    : schedule?.failed ? 'Jadwal SIAKAD belum berhasil dibaca.' : connected ? 'Perbarui agenda untuk mengambil jadwal dari SIAKAD.'
      : 'Aktifkan sinkronisasi untuk mengambil jadwal dari SIAKAD.';
  return <div className="schedule-note">
    {next ? next.daysAway > 0 && <p className="next-class">Kuliah berikutnya <strong><CourseDot tone={tones?.title(next.meeting.title)}/>{next.meeting.title}</strong>
      {' · ' + (next.daysAway === 1 ? 'Besok' : dayFormat.format(next.start)) + ', ' + hours(next.meeting)}
      {next.meeting.room && ' · ' + next.meeting.room}</p> : <p>{noSchedule}</p>}
    {week && schedule.checked_at && (schedule.failed || !connected) && <p className="schedule-stale">
      {schedule.failed ? 'Pembaruan jadwal gagal.' : 'Sinkronisasi jadwal berhenti.'} Data terakhir diperiksa {stamp(schedule.checked_at)}.
    </p>}
  </div>;
}

export function ScheduleDetails({ schedule, tones }: { schedule?: ScheduleSnapshot | null; tones?: CourseTones }) {
  const week = schedule?.week;
  return <section className="schedule schedule-reference" aria-label="Jadwal mingguan">
    {!!week?.meetings.length && <details className="schedule-week">
      <summary>Lihat jadwal mingguan <ChevronDown size={16} aria-hidden="true"/></summary>
      <p className="schedule-term">Kelas {week.class_name} · {week.term}</p>
      {weekdays.map((day, index) => {
        const meetings = week.meetings.filter(meeting => meeting.weekday === index + 1);
        return !!meetings.length && <div key={day} className="schedule-day">
          <h3>{day}</h3>
          <ul>{meetings.map((meeting, position) => <li key={meeting.code + '-' + meeting.starts_at + '-' + position}>
            <span>{hours(meeting)}</span>
            <div><strong><CourseDot tone={tones?.title(meeting.title)}/>{meeting.title}</strong><MeetingDetails meeting={meeting}/></div>
          </li>)}</ul>
        </div>;
      })}
    </details>}
    <a className="schedule-source" href={scheduleUrl} target="_blank" rel="noreferrer">Buka jadwal di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/></a>
  </section>;
}
