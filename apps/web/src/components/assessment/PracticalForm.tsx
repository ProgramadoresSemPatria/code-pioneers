'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { validateRepoUrl } from '@/lib/assessment/practical';

/** Campo da URL com validação local; só chama `onSubmit` com um repositório do GitHub bem formado. */
export function PracticalForm({
  onSubmit,
  sending,
}: {
  onSubmit: (repoUrl: string) => void;
  sending: boolean;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | undefined>();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const problem = validateRepoUrl(url);
    if (problem) {
      setError(problem);
      document.getElementById('repo-url')?.focus();
      return;
    }
    setError(undefined);
    onSubmit(url.trim());
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 max-w-[560px]">
      <Field
        id="repo-url"
        label="URL do repositório"
        hint="Repositório público no GitHub, como https://github.com/usuario/repositorio."
        error={error}
        type="text"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          if (error) setError(undefined);
        }}
      />
      <div className="mt-6">
        <Button type="submit" loading={sending}>
          Enviar desafio
        </Button>
      </div>
    </form>
  );
}
