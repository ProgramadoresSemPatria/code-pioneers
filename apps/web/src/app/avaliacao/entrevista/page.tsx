import type { Metadata } from 'next';
import { EntrevistaView } from './EntrevistaView';

export const metadata: Metadata = { title: 'Entrevista · Code Pioneers' };

export default function EntrevistaPage() {
  return <EntrevistaView />;
}
