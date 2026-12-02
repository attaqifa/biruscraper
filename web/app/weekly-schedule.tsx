import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { Meeting } from '../../src/schedule.ts';
import { nextMeeting, stamp, weekdays, type ScheduleSnapshot } from './model';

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

export function WeeklySchedule({ schedule, now, connected, working }: {
  schedule?: ScheduleSnapshot | null; now: number; connected: boolean; working: boolean;
}) {
  const week = schedule?.week;
  const next = week && nextMeeting(week.meetings, now);
  const noSchedule = week ? 'SIAKAD menampilkan jadwal kosong.' : working ? 'Jadwal akan muncul setelah diperiksa.'
    : schedule?.failed ? 'Jadwal SIAKAD belum berhasil dibaca.' : connected ? 'Perbarui agenda untuk mengambil jadwal dari SIAKAD.'
      : 'Aktifkan sinkronisasi untuk mengambil jadwal dari SIAKAD.';

  return <section className="schedule" aria-labelledby="schedule-heading">
    <div className="schedule-overview">
      <div>
        <h2 id="schedule-heading">Kuliah berikutnya</h2>
        {next ? <div className="schedule-next">
          <strong>{next.meeting.title}</strong>
          <p>{next.daysAway === 0 ? 'Hari ini' : next.daysAway === 1 ? 'Besok' : dayFormat.format(next.start)} · {hours(next.meeting)}</p>
          <MeetingDetails meeting={next.meeting}/>
        </div> : <p className="schedule-empty">{noSchedule}</p>}
        {week && schedule.checked_at && (schedule.failed || !connected) && <p className="schedule-stale">
          {schedule.failed ? 'Pembaruan jadwal gagal.' : 'Sinkronisasi jadwal berhenti.'} Data terakhir diperiksa {stamp(schedule.checked_at)}.
        </p>}
      </div>
    </div>
  </section>;
}

export function ScheduleDetails({ schedule }: { schedule?: ScheduleSnapshot | null }) {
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
            <div><strong>{meeting.title}</strong><MeetingDetails meeting={meeting}/></div>
          </li>)}</ul>
        </div>;
      })}
    </details>}
    <a className="schedule-source" href={scheduleUrl} target="_blank" rel="noreferrer">Buka jadwal di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/></a>
  </section>;
}
