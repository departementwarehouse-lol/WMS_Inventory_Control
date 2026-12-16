import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'WMS Inventory Control',
  description: 'WMS Inventory Control - CV. EPIC & PT. GEA',
  icons: {
    icon: '/images/favicon-anemone.png',
    shortcut: '/images/favicon-anemone.png',
    apple: '/images/favicon-anemone.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
