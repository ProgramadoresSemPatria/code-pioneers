'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { recoverResponseSchema, recoverSchema } from '@cp/shared/dto/auth';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { RecoveryCodeStep } from '@/components/RecoveryCodeStep';
import { Reveal } from '@/components/ui/Reveal';
import { api } from '@/lib/api';
import { authErrorMessage, type AuthMessage } from '@/lib/auth-messages';
import { fieldErrors, firstInvalid } from '@/lib/field-errors';

const FIELD_MESSAGES = {
  email: 'Informe um e-mail válido.',
  recoveryCode: 'Informe o código de 12 caracteres (XXXX-XXXX-XXXX).',
  newPassword: 'A senha precisa de pelo menos 8 caracteres.',
};

export function RecoverForm() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof FIELD_MESSAGES, string>>>({});
  const [alert, setAlert] = useState<AuthMessage | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const sending = useRef(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;

    const form = new FormData(e.currentTarget);
    const parsed = recoverSchema.safeParse({
      email: form.get('email'),
      recoveryCode: form.get('recoveryCode'),
      newPassword: form.get('newPassword'),
    });

    if (!parsed.success) {
      const errs = fieldErrors(parsed.error.issues, FIELD_MESSAGES);
      setErrors(errs);
      const first = firstInvalid(errs, ['email', 'recoveryCode', 'newPassword']);
      if (first) (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus();
      setAlert(null);
      return;
    }

    sending.current = true;
    setErrors({});
    setAlert(null);
    setLoading(true);
    try {
      const res = await api('/auth/password/recover', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        schema: recoverResponseSchema,
      });
      setRecoveryCode(res.recoveryCode);
      setLoading(false);
    } catch (err) {
      setAlert(authErrorMessage(err));
      sending.current = false;
      setLoading(false);
    }
  }

  if (recoveryCode) {
    return (
      <RecoveryCodeStep
        title="Guarde o novo código"
        code={recoveryCode}
        continueLabel="Continuar"
        onContinue={() => router.replace('/login?recuperada=1')}
      />
    );
  }

  return (
    <>
      <Reveal i={3} as="h2" className="mb-6 font-display text-2xl font-semibold tracking-[-0.01em]">
        Recuperar acesso
      </Reveal>

      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {alert ? <Alert tone="danger">{alert.text}</Alert> : null}

        <Reveal i={4}>
          <Field
            id="email"
            name="email"
            type="email"
            label="E-mail"
            autoComplete="email"
            placeholder="voce@exemplo.com"
            error={errors.email}
          />
        </Reveal>
        <Reveal i={5}>
          <Field
            id="recoveryCode"
            name="recoveryCode"
            type="text"
            inputMode="text"
            label="Código de recuperação"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX"
            hint="O código que você guardou ao criar a conta."
            error={errors.recoveryCode}
          />
        </Reveal>
        <Reveal i={6}>
          <Field
            id="newPassword"
            name="newPassword"
            type="password"
            label="Nova senha"
            autoComplete="new-password"
            placeholder="••••••••"
            hint="Pelo menos 8 caracteres."
            error={errors.newPassword}
          />
        </Reveal>

        <Reveal i={7}>
          <Button type="submit" loading={loading} className="w-full">
            Alterar senha
          </Button>
        </Reveal>

        <Reveal i={8} as="p" className="text-center text-sm text-muted">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-2 hover:underline"
          >
            Voltar para entrar
          </Link>
        </Reveal>
      </form>
    </>
  );
}
