import type { Metadata } from 'next';
import { PainelView } from './PainelView';

export const metadata: Metadata = { title: 'Painel · Code Pioneers' };

export default function PainelPage() {
  return <PainelView />;
}
