import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/ui/Brand';
import { CodeLookup } from '@/components/verify/CodeLookup';

export const metadata: Metadata = {
  title: 'Verificar certificado · Code Pioneers',
  robots: { index: false, follow: false },
};

export default async function VerifyIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code } = await searchParams;
  const typed = (Array.isArray(code) ? code[0] : code)?.trim();
  if (typed && typed.length <= 64) redirect(`/verify/${encodeURIComponent(typed)}`);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-6 pb-16 pt-8 sm:pt-12">
      <header>
        <Brand />
      </header>
      <h1 className="mt-12 font-display text-[clamp(32px,6vw,44px)] font-bold leading-[1.05] tracking-[-0.02em]">
        Verificar certificado
      </h1>
      <p className="mt-4 text-[15px] leading-relaxed text-muted">
        Digite o código que aparece no certificado (ou leia o QR code). A assinatura é conferida no
        seu navegador.
      </p>
      <CodeLookup />
    </main>
  );
}
