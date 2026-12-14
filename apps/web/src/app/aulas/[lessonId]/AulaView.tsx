'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { lessonProgressResultSchema, lessonViewSchema } from '@cp/shared/dto/enrollment';
import { Markdown } from '@/components/Markdown';
import { ComprehensionPanel } from '@/components/lesson/ComprehensionPanel';
import { SupportVideo } from '@/components/lesson/SupportVideo';
import { VideoPlayer } from '@/components/lesson/VideoPlayer';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { Button, buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { loginUrl, useApiResource } from '@/lib/useApiResource';

function LoadProblem({ error }: { error: Error }) {
  const code = error instanceof ApiErrorWeb ? error.code : '';
  const status = error instanceof ApiErrorWeb ? error.status : 0;
  if (code === 'MODULE_LOCKED') {
    return (
      <Alert tone="danger">
        Este módulo ainda está travado. <Link href="/painel">Voltar ao painel</Link>
      </Alert>
    );
  }
  if (status === 404) {
    return (
      <Alert tone="danger">
        Aula não encontrada. <Link href="/painel">Voltar ao painel</Link>
      </Alert>
    );
  }
  return <Alert tone="danger">Não foi possível carregar a aula. Recarregue a página.</Alert>;
}

/** O segmento da rota chega codificado (ex.: `a%2Fb`); decodifica e recodifica uma vez só. */
function encodedId(raw: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(raw));
  } catch {
    return encodeURIComponent(raw);
  }
}

export function AulaView({ lessonId }: { lessonId: string }) {
  const apiId = encodedId(lessonId);
  const router = useRouter();
  const pathname = usePathname();
  const { data, error } = useApiResource(`/lessons/${apiId}?include=video`, lessonViewSchema);
  const [marked, setMarked] = useState(false);
  const [sending, setSending] = useState(false);
  const [markError, setMarkError] = useState(false);
  const busy = useRef(false);

  const completed = marked || (data?.progress.completed ?? false);

  async function markRead() {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setMarkError(false);
    try {
      await api(`/lessons/${apiId}/progress`, {
        method: 'POST',
        body: JSON.stringify({ completed: true }),
        schema: lessonProgressResultSchema,
      });
      setMarked(true);
    } catch (err) {
      if (err instanceof ApiErrorWeb && err.status === 401) {
        router.replace(loginUrl(pathname));
        return;
      }
      setMarkError(true);
    }
    busy.current = false;
    setSending(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-6 pb-24 pt-8 sm:pt-12">
      <Reveal i={0} as="header" className="flex items-center justify-between gap-4">
        <Brand href="/painel" />
        <Link href="/painel" className="text-[14px] font-medium text-muted underline-offset-2 hover:text-text hover:underline">
          Painel
        </Link>
      </Reveal>

      <div aria-live="polite" className="mt-8">
        {error ? <LoadProblem error={error} /> : !data ? <p role="status" className="text-[15px] text-muted">Carregando…</p> : null}
      </div>

      {data ? (
        <>
          <Reveal i={1} as="div" className="mt-4">
            <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">{data.module.title}</p>
            <h1 className="mt-2 max-w-[24ch] font-display text-[clamp(30px,5.5vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]">
              {data.title}
            </h1>
          </Reveal>

          {data.type === 'VIDEO' ? (
            <Reveal i={2} className="mt-8 max-w-[800px]">
              <VideoPlayer
                lessonId={data.id}
                title={data.title}
                durationSec={data.durationSec}
                contentUrl={data.contentUrl}
                initialSeconds={data.progress.watchedSeconds}
                onCompleted={() => setMarked(true)}
              />
            </Reveal>
          ) : null}

          {data.type === 'TEXT' && data.video ? (
            <Reveal i={2} className="mt-8 max-w-[800px]">
              <SupportVideo video={data.video} />
            </Reveal>
          ) : null}

          <Reveal i={3} className="mt-8">
            <Markdown source={data.markdown} />
          </Reveal>

          {data.type === 'TEXT' && !completed ? (
            <div className="mt-10">
              <Button onClick={() => void markRead()} loading={sending}>
                Marcar como lida
              </Button>
              {markError ? (
                <div className="mt-4 max-w-[480px]">
                  <Alert tone="danger">Não foi possível salvar. Tente de novo.</Alert>
                </div>
              ) : null}
            </div>
          ) : null}

          {completed ? (
            <section aria-labelledby="explique-titulo" className="mt-12 max-w-[68ch] border-t border-line-strong pt-6">
              <h2 id="explique-titulo" className="font-display text-xl font-semibold tracking-[-0.01em]">
                Explique com suas palavras
              </h2>
              <ComprehensionPanel
                lessonId={data.id}
                prompt={data.explainPrompt}
                initial={data.comprehension}
                labelledBy="explique-titulo"
              />
            </section>
          ) : null}

          <nav className="mt-12" aria-label="Navegação">
            <Link href="/painel" className={buttonClass('ghost')}>
              <span className="cp-btn-label">Voltar ao painel</span>
            </Link>
          </nav>
        </>
      ) : null}
    </main>
  );
}
