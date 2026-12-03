import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/dm-sans';
import './style.css';

export const metadata: Metadata = { title: 'Biruscraper · Agenda kuliah', description: 'Jadwal kuliah SIAKAD dan tugas Moodle untuk mahasiswa Polinema.', robots: { index: false, follow: false } };
export const viewport: Viewport = { viewportFit: 'cover' };

// Runs before first paint so a dark device never flashes the light theme. A saved choice (Akun → Tampilan) wins;
// otherwise the device setting decides and is followed live. The script also owns the browser-bar theme colour.
const theme = `(function(){var root=document.documentElement,media=matchMedia('(prefers-color-scheme: dark)'),choice=null,bar=document.createElement('meta');
try{choice=localStorage.getItem('theme')}catch(e){}
bar.name='theme-color';document.head.appendChild(bar);
function apply(){var dark=choice==='dark'||(choice==='system'&&media.matches);root.dataset.theme=dark?'dark':'light';bar.content=dark?'#16212a':'#ffffff'}
apply();media.addEventListener('change',apply);
addEventListener('themechange',function(e){choice=e.detail;apply()});
addEventListener('storage',function(e){if(e.key==='theme'){choice=e.newValue;apply()}})})()`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="id" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: theme }}/></head><body>{children}</body></html>;
}
