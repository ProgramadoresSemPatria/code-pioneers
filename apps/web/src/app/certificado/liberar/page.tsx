import type { Metadata } from 'next';
import { LiberarForm } from './LiberarForm';

export const metadata: Metadata = {
  title: 'Liberar certificado · Code Pioneers',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Sem token: é onde o navegador fica depois que a página do link tira o token da barra de endereços.
export default function LiberarSemTokenPage() {
  return <LiberarForm token={null} />;
}
