import type { Metadata } from 'next';
import { ProvaView } from './ProvaView';

export const metadata: Metadata = { title: 'Prova · Code Pioneers' };

export default function ProvaPage() {
  return <ProvaView />;
}
