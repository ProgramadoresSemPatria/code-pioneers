import type { Metadata } from 'next';
import { safeNext } from '@/lib/routes';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Entrar · Code Pioneers' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; recuperada?: string | string[] }>;
}) {
  const { next, recuperada } = await searchParams;
  const raw = Array.isArray(next) ? next[0] : next;
  return <LoginForm next={safeNext(raw)} recovered={recuperada === '1'} />;
}
