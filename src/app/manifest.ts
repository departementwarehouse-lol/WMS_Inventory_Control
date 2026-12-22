import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'WMS Mobile — Warehouse Control',
    short_name: 'WMS Mobile',
    start_url: '/m',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f172a',
    icons: [
      {
        src: '/images/logo-anemone.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
