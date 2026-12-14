'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { loginSchema, userDtoSchema } from '@cp/shared/dto/auth';
import { Alert } from '@/components/ui/Alert';
import { AuthTabs } from '@/components/ui/AuthTabs';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Reveal';
import { api } from '@/lib/api';
import { authErrorMessage, type AuthMessage } from '@/lib/auth-messages';
import { fieldErrors, firstInvalid } from '@/lib/field-errors';

type FieldErrors = Partial<Record<'email' | 'password', string>>;

const FIELD_MESSAGES: Record<keyof FieldErrors, string> = {
  email: 'Informe um e-mail válido.',
  password: 'Informe sua senha.',
};

export function LoginForm({ next, recovered = false }: { next: string; recovered?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<AuthMessage | null>(null);
  const sending = useRef(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;

    const form = new FormData(e.currentTarget);
    const parsed = loginSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });

    if (!parsed.success) {
      const errs = fieldErrors(parsed.error.issues, FIELD_MESSAGES);
      setErrors(errs);
      const first = firstInvalid(errs, ['email', 'password']);
      if (first) (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus();
      setAlert(null);
      return;
    }

    sending.current = true;
    setErrors({});
    setAlert(null);
    setLoading(true);
    try {
      await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        schema: userDtoSchema,
      });
      router.replace(next);
    } catch (err) {
      setAlert(authErrorMessage(err));
      sending.current = false;
      setLoading(false);
    }
  }

  return (
    <>
      <Reveal i={3}>
        <AuthTabs active="login" />
      </Reveal>

      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {recovered && !alert ? (
          <Alert tone="ok">Senha alterada. Entre com a nova senha.</Alert>
        ) : null}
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
            id="password"
            name="password"
            type="password"
            label="Senha"
            autoComplete="current-password"
            placeholder="••••••••"
            error={errors.password}
          />
        </Reveal>

        <Reveal i={6} as="p" className="text-sm">
          <Link
            href="/recuperar-senha"
            className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-2 hover:underline"
          >
            Esqueci a senha
          </Link>
        </Reveal>

        <Reveal i={7}>
          <Button type="submit" loading={loading} className="w-full">
            Entrar
          </Button>
        </Reveal>

        <Reveal i={8} as="p" className="text-center text-sm text-muted">
          Ainda não tem conta?{' '}
          <Link href="/cadastro" className="font-semibold text-accent underline-offset-2 hover:underline">
            Criar conta
          </Link>
        </Reveal>
      </form>
    </>
  );
}
