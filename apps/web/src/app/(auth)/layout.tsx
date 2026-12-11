import type { ReactNode } from 'react';
import { Brand } from '@/components/ui/Brand';
import { PointerGlow } from '@/components/ui/PointerGlow';
import { Reveal } from '@/components/ui/Reveal';
import { Streaks } from '@/components/ui/Streaks';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative isolate grid min-h-dvh place-items-start justify-items-center overflow-hidden">
      <PointerGlow />
      <Streaks />

      <div className="relative z-10 flex w-full max-w-[760px] flex-col items-center px-6 pb-16 pt-8 text-center sm:pt-12">
        <Reveal i={0}>
          <Brand />
        </Reveal>

        <Reveal
          i={1}
          as="h1"
          className="mt-8 font-display text-[clamp(36px,5vw,64px)] font-bold leading-[1] tracking-[-0.025em] text-balance sm:mt-12"
        >
          <span className="text-accent">Prove</span> o que você sabe.
        </Reveal>

        <Reveal
          i={2}
          as="p"
          className="mx-auto mt-4 max-w-[440px] text-pretty text-base leading-[1.55] text-muted sm:text-[17px]"
        >
          Aulas, prova, desafio prático e entrevista com IA. No fim, um certificado que qualquer
          pessoa pode verificar.
        </Reveal>

        <div className="mt-10 w-full max-w-[400px] text-left">{children}</div>
      </div>
    </main>
  );
}
