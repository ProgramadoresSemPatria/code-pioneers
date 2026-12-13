import type { Metadata } from 'next';
import { safeNext } from '@/lib/routes';
import { LoginForm } from './LoginForm';

// O ?next= pode carregar o token do link de liberação: sem Referer a partir daqui.
export const metadata: Metadata = { title: 'Entrar · Code Pioneers', referrer: 'no-referrer' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; recuperada?: string | string[] }>;
}) {
  const { next, recuperada } = await searchParams;
  const raw = Array.isArray(next) ? next[0] : next;
  return <LoginForm next={safeNext(raw)} recovered={recuperada === '1'} />;
}
