import type { Metadata } from 'next';
import { ResultadoView } from './ResultadoView';

export const metadata: Metadata = { title: 'Resultado · Code Pioneers' };

export default function ResultadoPage() {
  return <ResultadoView />;
}
