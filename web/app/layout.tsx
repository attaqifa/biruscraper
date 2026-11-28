import type { Metadata } from 'next';
import '@fontsource-variable/dm-sans';
import './style.css';

export const metadata: Metadata = { title: 'Biruscraper · Agenda tugas', description: 'Agenda tugas Moodle pribadi mahasiswa Polinema.', robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
