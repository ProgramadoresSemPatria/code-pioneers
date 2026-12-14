'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { normalizeRecoveryCode } from '@cp/shared/dto/auth';
import { userDtoSchema } from '@cp/shared/dto/auth';
import { releaseRedeemResultSchema, releaseRedeemSchema } from '@cp/shared/dto/verify';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { Button, buttonClass } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { loginUrl } from '@/lib/useApiResource';
import {
  parseReleaseHash,
  RELEASE_PATH,
  stashReleaseToken,
  takeReleaseToken,
} from '@/lib/release-token';

type Phase = 'checking' | 'ready' | 'missing';

type Problem = { text: string; renew?: boolean };

function remainingText(details: ApiErrorWeb['details']): string {
  const n = details?.remainingAttempts;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return 'Código incorreto.';
  if (n === 0) return 'Código incorreto. Não restam tentativas.';
  if (n === 1) return 'Código incorreto. Resta 1 tentativa.';
  return `Código incorreto. Restam ${n} tentativas.`;
}

function problemFor(err: unknown): Problem {
  if (!(err instanceof ApiErrorWeb)) return { text: 'Não foi possível liberar agora. Tente de novo.' };
  switch (err.code) {
    case 'INVALID_RELEASE_CODE':
      return { text: remainingText(err.details) };
    case 'RELEASE_EXPIRED':
      return { text: 'Este link expirou.', renew: true };
    case 'RELEASE_LOCKED':
      return { text: 'Este link foi bloqueado por excesso de tentativas.', renew: true };
    case 'RELEASE_ALREADY_USED':
      return { text: 'Este link já foi usado.', renew: true };
    case 'CERTIFICATE_ALREADY_ISSUED':
      return { text: 'Seu certificado já foi emitido. Abra o resultado para ver as opções.' };
  }
  if (err.status === 429) return { text: 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.' };
  if (err.status === 401) return { text: 'Sua sessão expirou. Entre de novo e abra o link outra vez.' };
  if (err.status === 404) return { text: 'Link não encontrado.', renew: true };
  if (err.code === 'NETWORK') return { text: 'Sem conexão com o servidor. Tente de novo.' };
  return { text: 'Não foi possível liberar agora. Tente de novo.' };
}

/**
 * O token vem do fragmento da URL (ADR 0027) ou, na volta do login, do sessionStorage. Sai da barra de endereços
 * na hora (replaceState) e do storage ao ser lido; daí só existe na memória desta página. Nunca em título, log,
 * query ou link.
 */
export function LiberarForm() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('checking');
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(false);
  const sending = useRef(false);
  const started = useRef(false);

  const settle = useCallback(
    (found: string) => {
      // A página é pública (o fragmento não chega ao servidor): confere a sessão aqui.
      api('/auth/me', { schema: userDtoSchema })
        .then(() => {
          setToken(found);
          setPhase('ready');
        })
        .catch((err: unknown) => {
          if (err instanceof ApiErrorWeb && err.status === 401 && stashReleaseToken(found, window.sessionStorage)) {
            router.replace(loginUrl(RELEASE_PATH));
            return;
          }
          // Outro erro (ou storage indisponível): o token segue na memória e a API decide no envio.
          setToken(found);
          setPhase('ready');
        });
    },
    [router],
  );

  useEffect(() => {
    // Lê o fragmento, limpa a barra e consome o storage (sempre, para não sobrar token velho).
    function readUrl(initial: boolean) {
      const { hash, pathname, search } = window.location;
      if (hash) window.history.replaceState(null, '', pathname + search);
      const stored = initial ? takeReleaseToken(window.sessionStorage) : null;
      const found = parseReleaseHash(hash) ?? stored;
      if (found) {
        setPhase('checking');
        settle(found);
      } else if (initial) setPhase('missing');
    }
    // hashchange: o aluno colou o link estando já nesta página.
    const onHashChange = () => readUrl(false);
    window.addEventListener('hashchange', onHashChange);
    if (!started.current) {
      started.current = true; // o modo estrito remonta: o storage já foi consumido
      readUrl(true);
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [settle]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || !token) return;
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) {
      setProblem(null);
      setFieldError('Confira o código: são 12 letras e números, como ABCD-EFGH-JKMN.');
      (e.currentTarget.elements.namedItem('code') as HTMLElement | null)?.focus();
      return;
    }
    const body = releaseRedeemSchema.safeParse({ token, code: normalized });
    if (!body.success) {
      setProblem({ text: 'Link inválido.', renew: true });
      return;
    }
    sending.current = true;
    setFieldError(undefined);
    setProblem(null);
    setLoading(true);
    try {
      const res = await api('/certificates/release', {
        method: 'POST',
        body: JSON.stringify(body.data),
        schema: releaseRedeemResultSchema,
      });
      // replace: o link com o token não fica no histórico. Segue travado até a navegação.
      router.replace(`/verify/${encodeURIComponent(res.code)}`);
      return;
    } catch (err) {
      setProblem(problemFor(err));
    }
    sending.current = false;
    setLoading(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-6 pb-16 pt-8 sm:pt-12">
      <Reveal i={0} as="header">
        <Brand />
      </Reveal>

      <Reveal
        i={1}
        as="h1"
        className="mt-12 font-display text-[clamp(32px,6vw,44px)] font-bold leading-[1.05] tracking-[-0.02em]"
      >
        Liberar certificado
      </Reveal>

      {phase === 'checking' ? (
        <p role="status" className="mt-4 text-[15px] text-muted">Carregando…</p>
      ) : token ? (
        <>
          <Reveal i={2} as="p" className="mt-4 text-[15px] leading-relaxed text-muted">
            Digite o código de liberação que apareceu junto com o link na tela de resultado.
            Maiúsculas, espaços e hífens não importam.
          </Reveal>
          <form onSubmit={(e) => void onSubmit(e)} noValidate className="mt-8 flex flex-col gap-5">
            {problem ? (
              <Alert tone="danger">
                {problem.text}
                {problem.renew ? (
                  <>
                    {' '}
                    <Link href="/resultado">Gerar novo link e código</Link>
                  </>
                ) : null}
              </Alert>
            ) : null}
            <Reveal i={3}>
              <Field
                id="code"
                name="code"
                label="Código de liberação"
                hint="Exemplo: ABCD-EFGH-JKMN"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={64}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                error={fieldError}
              />
            </Reveal>
            <Reveal i={4}>
              <Button type="submit" loading={loading} className="w-full">
                Liberar certificado
              </Button>
            </Reveal>
          </form>
        </>
      ) : (
        <div className="mt-8 flex flex-col gap-5">
          <Alert tone="danger">
            Abra o link que você recebeu na tela de resultado. Este endereço está incompleto ou o
            link já foi aberto nesta página.
          </Alert>
          <Link href="/resultado" className={buttonClass('ghost', 'w-full')}>
            Ir para o resultado
          </Link>
        </div>
      )}
    </main>
  );
}
