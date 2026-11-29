import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Strichwort: snap it, say it',
  description: 'Snap anything. It draws itself, a voice names every part in German, then you win the words back by saying them, with der, die or das.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f5f5f5',
  // F13's visual language is light; opt out of browsers' automatic dark-mode recolouring (it murks the SVG fills).
  colorScheme: 'only light',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers opts every page into dynamic rendering, which the per-request CSP nonce needs.
  await headers();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
