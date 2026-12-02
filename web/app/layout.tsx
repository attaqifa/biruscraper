import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/dm-sans';
import './style.css';

export const metadata: Metadata = { title: 'Biruscraper · Agenda kuliah', description: 'Jadwal kuliah SIAKAD dan tugas Moodle untuk mahasiswa Polinema.', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#ffffff', viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
