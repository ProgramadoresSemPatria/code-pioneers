'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  enrollmentCreatedSchema,
  trailSummarySchema,
  type TrailSummary,
} from '@cp/shared/dto/enrollment';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { Button, buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';

const LOGIN = '/login?next=' + encodeURIComponent('/trilhas');
const trailsSchema = z.array(trailSummarySchema);

export function TrilhasView() {
  const router = useRouter();
  const [trails, setTrails] = useState<TrailSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<TrailSummary | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<'active' | 'generic' | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    api('/trails', { schema: trailsSchema })
      .then((list) => alive && setTrails(list))
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiErrorWeb && err.status === 401) router.replace(LOGIN);
        else setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [router]);

  function open(trail: TrailSummary) {
    setProblem(null);
    setSelected(trail);
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
  }

  async function confirm() {
    if (busy.current || !selected) return;
    busy.current = true;
    setSending(true);
    try {
      await api('/enrollments', {
        method: 'POST',
        body: JSON.stringify({ trailSlug: selected.slug }),
        schema: enrollmentCreatedSchema,
      });
      router.push('/painel');
      return; // mantém o botão ocupado até a navegação
    } catch (err) {
      if (err instanceof ApiErrorWeb && err.status === 401) {
        router.replace(LOGIN);
        return;
      }
      setProblem(err instanceof ApiErrorWeb && err.code === 'ACTIVE_ENROLLMENT' ? 'active' : 'generic');
      close();
    }
    busy.current = false;
    setSending(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-6 pb-20 pt-8 sm:pt-12">
      <Reveal i={0} as="header">
        <Brand />
      </Reveal>

      <Reveal
        i={1}
        as="h1"
        className="mt-12 font-display text-[clamp(32px,6vw,52px)] font-bold leading-[1.05] tracking-[-0.02em]"
      >
        Escolha sua trilha
      </Reveal>
      <Reveal i={2} as="p" className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-muted">
        Você cursa uma trilha por vez. Cada uma termina em uma prova e, passando, no certificado.
      </Reveal>

      <div className="mt-8" aria-live="polite">
        {problem === 'active' ? (
          <Alert tone="danger">
            Você já tem uma trilha ativa.{' '}
            <Link href="/painel">Ir para o painel</Link>
          </Alert>
        ) : null}
        {problem === 'generic' ? (
          <Alert tone="danger">Não foi possível matricular. Tente de novo.</Alert>
        ) : null}
        {loadError ? <Alert tone="danger">Não foi possível carregar as trilhas. Recarregue a página.</Alert> : null}
      </div>

      <ul className="mt-6 grid list-none gap-x-10 gap-y-0 p-0 md:grid-cols-3">
        {(trails ?? []).map((t, n) => (
          <li key={t.slug} className="contents">
            <Reveal
              i={3 + n}
              as="article"
              className="flex flex-col border-t border-line-strong py-6 md:min-h-[300px]"
            >
              <span aria-hidden="true" className="font-display text-sm font-semibold tabular-nums text-accent">
                {String(n + 1).padStart(2, '0')}
              </span>
              <h2 className="mt-4 font-display text-2xl font-semibold leading-tight tracking-[-0.01em]">
                {t.name}
              </h2>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted">{t.description}</p>
              <Button onClick={() => open(t)} className="mt-6 self-start">
                Escolher<span className="sr-only"> {t.name}</span>
              </Button>
            </Reveal>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-labelledby="matricula-titulo"
        onClose={() => setSelected(null)}
        onCancel={(e) => {
          if (busy.current) e.preventDefault();
        }}
        className="m-auto w-[min(92vw,440px)] rounded-lg bg-surface p-7 text-text shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
      >
        <h2 id="matricula-titulo" className="font-display text-xl font-semibold tracking-[-0.01em]">
          {selected?.name ?? 'Trilha'}
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          Você só pode cursar uma trilha. Confirmar?
        </p>
        <div className="mt-7 flex flex-wrap justify-end gap-3">
          <button type="button" className={buttonClass('ghost')} onClick={close} disabled={sending}>
            <span className="cp-btn-label">Cancelar</span>
          </button>
          <Button onClick={() => void confirm()} loading={sending}>
            Confirmar
          </Button>
        </div>
      </dialog>
    </main>
  );
}
