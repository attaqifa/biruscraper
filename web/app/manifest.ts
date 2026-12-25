import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

// Lets a phone or laptop install the agenda as an app icon that opens without the browser bar.
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'Biruscraper · Agenda kuliah', short_name: 'Biruscraper', description: 'Jadwal kuliah SIAKAD dan tugas Moodle untuk mahasiswa Polinema.',
    lang: 'id', start_url: '/', display: 'standalone', background_color: '#f8f9f5', theme_color: '#ffffff',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
}
