import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans, IBM_Plex_Serif, JetBrains_Mono } from 'next/font/google';

import { Providers } from './providers';
import './globals.css';

/**
 * Шрифты — все три из семейства IBM Plex + JetBrains Mono.
 * Все проверены на cyrillic-сабсет, без него next/font бросает ошибку.
 *
 * Display: IBM Plex Serif — характерный технический серив, не классический
 *          «editorial» Playfair, и не вычурный Spectral. Отлично сидит в
 *          industrial-typewriter эстетике, у Plex'а есть «мехнаический»
 *          characher без излишней декоративности.
 * Sans: IBM Plex Sans — пара к Serif из той же семьи, согласованные пропорции.
 * Mono: JetBrains Mono — для лейблов, бренда, чисел, технических элементов.
 *          Используется не только для кода — это структурный шрифт UI.
 */
const plexSerif = IBM_Plex_Serif({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const plexSans = IBM_Plex_Sans({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'SyncTeam',
    template: '%s · SyncTeam',
  },
  description:
    'Платформа для синхронизации работы команд: задачи, события, уведомления.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F0E8D9' },
    { media: '(prefers-color-scheme: dark)', color: '#1A1611' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ru"
      suppressHydrationWarning
      className={`${plexSerif.variable} ${plexSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-svh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
