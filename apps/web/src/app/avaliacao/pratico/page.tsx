import type { Metadata } from 'next';
import { PraticoView } from './PraticoView';

export const metadata: Metadata = { title: 'Desafio prático · Code Pioneers' };

export default function PraticoPage() {
  return <PraticoView />;
}
