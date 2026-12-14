import type { Metadata } from 'next';
import { LiberarForm } from './LiberarForm';

// O token vem no fragmento da URL: sem Referer em requisições da página e fora de buscadores
// (o header vem do next.config).
export const metadata: Metadata = {
  title: 'Liberar certificado · Code Pioneers',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function LiberarPage() {
  return <LiberarForm />;
}
