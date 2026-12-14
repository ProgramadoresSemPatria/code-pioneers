'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  recoverResponseSchema,
  regenerateRecoveryCodeSchema,
  userDtoSchema,
  type UserDto,
} from '@cp/shared/dto/auth';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Reveal';
import { RecoveryCodeStep } from '@/components/RecoveryCodeStep';
import { api, ApiErrorWeb } from '@/lib/api';
import { clearReleaseToken } from '@/lib/release-token';
import { authErrorMessage } from '@/lib/auth-messages';

const LOGIN = '/login?next=%2Fconta';

export function ContaView() {
  const router = useRouter();
  const [user, setUser] = useState<UserDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [alert, setAlert] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const sending = useRef(false);
  const sectionRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let alive = true;
    api('/auth/me', { schema: userDtoSchema })
      .then((u) => alive && setUser(u))
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiErrorWeb && err.status === 401) router.replace(LOGIN);
        else setLoadError(authErrorMessage(err).text);
      });
    return () => {
      alive = false;
    };
  }, [router]);

  async function onGenerate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const parsed = regenerateRecoveryCodeSchema.safeParse({ password });
    if (!parsed.success) {
      setFieldError('Informe sua senha atual.');
      setAlert(null);
      (e.currentTarget.elements.namedItem('password') as HTMLElement | null)?.focus();
      return;
    }
    sending.current = true;
    setFieldError(undefined);
    setAlert(null);
    setLoading(true);
    try {
      const res = await api('/auth/recovery-code', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        schema: recoverResponseSchema,
      });
      setPassword('');
      setNewCode(res.recoveryCode);
    } catch (err) {
      if (err instanceof ApiErrorWeb && err.code === 'INVALID_CREDENTIALS') {
        setFieldError('Senha incorreta.');
      } else if (err instanceof ApiErrorWeb && err.status === 401) {
        router.replace(LOGIN);
        return;
      } else {
        setAlert(authErrorMessage(err).text);
      }
    }
    sending.current = false;
    setLoading(false);
  }

  async function onLogout() {
    setLeaving(true);
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Sessão já inválida ou rede fora: sair da tela de qualquer jeito.
    }
    clearReleaseToken(window.sessionStorage);
    router.replace('/login');
  }

  function finish() {
    setNewCode(null);
    requestAnimationFrame(() => sectionRef.current?.focus());
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-6 pb-16 pt-8 sm:pt-12">
      <Reveal i={0} as="header" className="flex items-center justify-between gap-4">
        <Brand href="/painel" />
        <Button variant="ghost" onClick={() => void onLogout()} loading={leaving} className="!min-h-11 !px-5 !py-2 !text-sm">
          Sair
        </Button>
      </Reveal>

      <Reveal
        i={1}
        as="h1"
        className="mt-12 font-display text-[clamp(32px,6vw,44px)] font-bold leading-[1.05] tracking-[-0.02em]"
      >
        Minha conta
      </Reveal>

      {loadError ? (
        <div className="mt-8">
          <Alert tone="danger">{loadError}</Alert>
        </div>
      ) : null}

      <Reveal i={2} as="dl" className="mt-8 grid gap-4 border-b border-line pb-8 text-[15px]">
        <div>
          <dt className="text-[13px] font-semibold text-muted">Nome</dt>
          <dd className="mt-1 min-h-6 font-medium">{user?.name ?? ''}</dd>
        </div>
        <div>
          <dt className="text-[13px] font-semibold text-muted">E-mail</dt>
          <dd className="mt-1 min-h-6 break-all font-medium">{user?.email ?? ''}</dd>
        </div>
      </Reveal>

      <div className="mt-8">
        {newCode ? (
          <RecoveryCodeStep
            title="Guarde o novo código"
            code={newCode}
            continueLabel="Concluir"
            onContinue={finish}
          />
        ) : (
          <section aria-labelledby="codigo-titulo">
            <Reveal i={3}>
              <h2
                id="codigo-titulo"
                ref={sectionRef}
                tabIndex={-1}
                className="font-display text-2xl font-semibold tracking-[-0.01em] outline-none"
              >
                Código de recuperação
              </h2>
            </Reveal>
            <Reveal i={4} as="p" className="mt-3 text-sm leading-relaxed text-muted">
              É o que permite redefinir sua senha se você esquecê-la. Gerar um novo código invalida
              o anterior.
            </Reveal>

            <form onSubmit={(e) => void onGenerate(e)} noValidate className="mt-6 flex flex-col gap-5">
              {alert ? <Alert tone="danger">{alert}</Alert> : null}
              <Reveal i={5}>
                <Field
                  id="password"
                  name="password"
                  type="password"
                  label="Senha atual"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  error={fieldError}
                />
              </Reveal>
              <Reveal i={6}>
                <Button type="submit" loading={loading} className="w-full">
                  Gerar novo código
                </Button>
              </Reveal>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
