import type { Metadata } from 'next';
import { ContaView } from './ContaView';

export const metadata: Metadata = { title: 'Minha conta · Code Pioneers' };

export default function ContaPage() {
  return <ContaView />;
}
