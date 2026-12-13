import type { Metadata } from 'next';
import { AulaView } from './AulaView';

export const metadata: Metadata = { title: 'Aula · Code Pioneers' };

export default async function AulaPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  return <AulaView key={lessonId} lessonId={lessonId} />;
}
