'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { registerResponseSchema, registerSchema } from '@cp/shared/dto/auth';
import { Alert } from '@/components/ui/Alert';
import { AuthTabs } from '@/components/ui/AuthTabs';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { RecoveryCodeStep } from '@/components/RecoveryCodeStep';
import { Reveal } from '@/components/ui/Reveal';
import { api } from '@/lib/api';
import { authErrorMessage, type AuthMessage } from '@/lib/auth-messages';
import { fieldErrors, firstInvalid } from '@/lib/field-errors';

type FieldErrors = Partial<Record<'name' | 'email' | 'password', string>>;

const FIELD_MESSAGES: Record<keyof FieldErrors, string> = {
  name: 'Informe seu nome (2 a 80 caracteres).',
  email: 'Informe um e-mail válido.',
  password: 'A senha precisa de pelo menos 8 caracteres.',
};

export function CadastroForm() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<AuthMessage | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const sending = useRef(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;

    const form = new FormData(e.currentTarget);
    const parsed = registerSchema.safeParse({
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password'),
    });

    if (!parsed.success) {
      const errs = fieldErrors(parsed.error.issues, FIELD_MESSAGES);
      setErrors(errs);
      const first = firstInvalid(errs, ['name', 'email', 'password']);
      if (first) (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus();
      setAlert(null);
      return;
    }

    sending.current = true;
    setErrors({});
    setAlert(null);
    setLoading(true);
    try {
      const res = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        schema: registerResponseSchema,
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
        title="Guarde este código"
        code={recoveryCode}
        continueLabel="Continuar"
        onContinue={() => router.replace('/trilhas')}
      />
    );
  }

  return (
    <>
      <Reveal i={3}>
        <AuthTabs active="cadastro" />
      </Reveal>

      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {alert ? (
          <Alert tone="danger">
            {alert.text}
            {alert.action ? (
              <>
                {' '}
                <Link href={alert.action.href}>{alert.action.label}</Link>
              </>
            ) : null}
          </Alert>
        ) : null}

        <Reveal i={4}>
          <Field
            id="name"
            name="name"
            label="Nome"
            autoComplete="name"
            placeholder="Como aparece no certificado"
            error={errors.name}
          />
        </Reveal>
        <Reveal i={5}>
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
        <Reveal i={6}>
          <Field
            id="password"
            name="password"
            type="password"
            label="Senha"
            autoComplete="new-password"
            placeholder="••••••••"
            hint="Pelo menos 8 caracteres."
            error={errors.password}
          />
        </Reveal>

        <Reveal i={7}>
          <Button type="submit" loading={loading} className="w-full">
            Criar conta
          </Button>
        </Reveal>

        <Reveal i={8} as="p" className="text-center text-sm text-muted">
          Já tem conta?{' '}
          <Link href="/login" className="font-semibold text-accent underline-offset-2 hover:underline">
            Entrar
          </Link>
        </Reveal>
      </form>
    </>
  );
}
