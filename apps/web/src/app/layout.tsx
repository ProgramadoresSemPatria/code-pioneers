import type { Metadata, Viewport } from 'next';
import { Fraunces, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { siteUrl } from '@/lib/site-url';
import './globals.css';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

// A CSP usa nonce por request (ADR 0018): nenhuma página pode ser pré-renderizada no build.
export const dynamic = 'force-dynamic';

const DESCRIPTION =
  'Aulas, prova, desafio prático e entrevista com IA. No fim, um certificado que qualquer pessoa pode verificar.';

export const metadata: Metadata = {
  metadataBase: siteUrl(process.env.NEXT_PUBLIC_SITE_URL),
  title: 'Code Pioneers',
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'Code Pioneers',
    locale: 'pt_BR',
    title: 'Code Pioneers: Prove o que você sabe.',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Code Pioneers: Prove o que você sabe.',
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: '#0a0a0c',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${fraunces.variable} ${jakarta.variable}`}>
      <body>{children}</body>
    </html>
  );
}
