import Link from 'next/link';
import { ArrowIcon, buttonClass } from '@/components/ui/Button';
import { Brand } from '@/components/ui/Brand';
import { PointerGlow } from '@/components/ui/PointerGlow';
import { Reveal } from '@/components/ui/Reveal';
import { Streaks } from '@/components/ui/Streaks';

export default function Home() {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden">
      <PointerGlow />
      <Streaks />

      <div className="relative z-10 flex w-full max-w-[760px] flex-col items-center px-6 pb-20 pt-14 text-center sm:pt-[72px]">
        <Reveal i={0} className="mb-10">
          <Brand />
        </Reveal>

        <Reveal
          i={1}
          as="h1"
          className="mt-6 font-display text-[clamp(44px,6.2vw,88px)] font-bold leading-[.98] tracking-[-0.025em] text-balance sm:mt-14"
        >
          <span className="text-accent">Prove</span> o que você sabe.
        </Reveal>

        <Reveal
          i={2}
          as="p"
          className="mx-auto mt-5 max-w-[440px] text-pretty text-[17px] leading-[1.55] text-muted sm:text-lg"
        >
          Aulas, prova, desafio prático e entrevista com IA. No fim, um certificado que qualquer
          pessoa pode verificar.
        </Reveal>

        <Reveal
          i={3}
          className="mt-10 flex w-full max-w-[400px] flex-col gap-3 sm:flex-row"
        >
          <Link href="/cadastro" className={buttonClass('primary', 'flex-1')}>
            <span className="cp-btn-label">Criar conta</span>
            <ArrowIcon />
          </Link>
          <Link href="/login" className={buttonClass('ghost', 'flex-1')}>
            <span className="cp-btn-label">Entrar</span>
          </Link>
        </Reveal>
      </div>
    </main>
  );
}
