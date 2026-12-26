import type { MetadataRoute } from 'next';

/** SPARK's name and icon. "browser" keeps Chrome from offering its own install, because the inbox is only in the desktop app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SPARK',
    short_name: 'SPARK',
    description: "HackUTD's email for sponsors and professors",
    start_url: '/',
    display: 'browser',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
