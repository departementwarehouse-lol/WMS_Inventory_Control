import type { Metadata } from 'next';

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
      <body
        style={{
          margin: 0,
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
          background: '#f6f7f9',
          color: '#111827',
        }}
      >
        {children}
      </body>
    </html>
  );
}
