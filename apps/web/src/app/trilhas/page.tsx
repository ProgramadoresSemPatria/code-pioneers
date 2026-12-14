import type { Metadata } from 'next';
import { TrilhasView } from './TrilhasView';

export const metadata: Metadata = { title: 'Escolha sua trilha · Code Pioneers' };

export default function TrilhasPage() {
  return <TrilhasView />;
}
