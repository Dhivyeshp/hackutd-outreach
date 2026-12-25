import type { MetadataRoute } from 'next';

/** What makes SPARK installable: its name, icon and own window. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SPARK',
    short_name: 'SPARK',
    description: "HackUTD's email for sponsors and professors",
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Sent', url: '/activity' },
      { name: 'Contacts', url: '/contacts' },
    ],
  };
}
