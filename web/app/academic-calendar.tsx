import { ArrowUpRight, ChevronDown } from 'lucide-react';
import calendar from '../../src/academic-calendar.json';
import { wibDate } from './model';

type CalendarEvent = (typeof calendar.groups)[number]['events'][number];
const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const events = calendar.groups.flatMap(({ label, events }) => events.map(event => ({ ...event, group: label })))
  .sort((a, b) => a.starts_on.localeCompare(b.starts_on));
const semesters = calendar.groups.filter(group => group.kind === 'semester');
const holidays = calendar.groups.find(group => group.kind === 'holidays');

// What the calendar says about one day (holiday, exam week, semester break), so a weekly timetable never misleads.
export const calendarNote = (day: string) => events.filter(event => event.starts_on <= day && event.ends_on >= day
  && !event.title.startsWith('Daftar ulang')).map(event => event.title).join(' · ');

function EventDates({ event }: { event: CalendarEvent }) {
  const ends = <time dateTime={event.ends_on}>{date.format(new Date(event.ends_on))}</time>;
  if (event.starts_on === event.ends_on) return ends;
  const startLabel = event.starts_on.slice(0, 7) === event.ends_on.slice(0, 7)
    ? Number(event.starts_on.slice(8)) : date.format(new Date(event.starts_on));
  return <><time dateTime={event.starts_on}>{startLabel}</time>–{ends}</>;
}

function EventList({ events }: { events: CalendarEvent[] }) {
  return <ul className="rows">
    {events.map(event => <li key={event.title}>
      <strong>{event.title}</strong>
      <p><EventDates event={event}/></p>
    </li>)}
  </ul>;
}

export function AcademicCalendar({ now }: { now: number }) {
  const today = wibDate(now);
  const covered = today >= calendar.starts_on && today <= calendar.ends_on;
  const next = covered ? events.findLast(event => event.starts_on <= today && event.ends_on >= today)
    ?? events.find(event => event.starts_on > today) : undefined;

  return <section className="academic-calendar" aria-labelledby="academic-calendar-heading">
    <div className="academic-calendar-overview">
      <div>
        <h2 id="academic-calendar-heading">Kalender akademik</h2>
        <p>Tahun akademik {calendar.year}</p>
      </div>
      {next ? <div className="academic-calendar-next">
        <strong>{next.title}</strong>
        <p><EventDates event={next}/> · {next.group}</p>
      </div> : <p className="academic-calendar-next">
        {covered ? 'Tidak ada tanggal berikutnya dalam kalender ini.' : 'Lihat sumber Polinema untuk kalender tahun berjalan.'}
      </p>}
    </div>
    <details className="academic-calendar-details">
      <summary>Lihat semua tanggal <ChevronDown size={16} aria-hidden="true"/></summary>
      <div className="academic-calendar-source">
        <p>Tanggal dapat berubah. Cek jam dan ruang ujian pada jadwal kelas.</p>
        <a href={calendar.source.page} target="_blank" rel="noreferrer">Buka kalender resmi Polinema <ArrowUpRight size={15} aria-hidden="true"/></a>
      </div>
      <div className="academic-calendar-groups">
        {semesters.map(group => <div key={group.label}>
          <h3>{group.label}</h3>
          <EventList events={group.events}/>
        </div>)}
      </div>
      {holidays && <details className="academic-calendar-holidays">
        <summary>{holidays.label} <ChevronDown size={16} aria-hidden="true"/></summary>
        <EventList events={holidays.events}/>
      </details>}
    </details>
  </section>;
}
