import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'WMS Inventory Control',
  description: 'WMS Inventory Control - Backend Foundation',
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
