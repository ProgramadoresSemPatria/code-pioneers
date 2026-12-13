'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReleaseViewDto } from '@cp/shared/dto/result';
import { Alert } from '@/components/ui/Alert';
import { buttonClass, ArrowIcon } from '@/components/ui/Button';
import { releaseHref } from '@/lib/result';

function CopyRow({
  label,
  value,
  onCopied,
}: {
  label: string;
  value: string;
  onCopied: () => void;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      onCopied();
    } catch {
      // Sem permissão de área de transferência: o valor continua visível para copiar à mão.
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">{label}</p>
        <p className="mt-1 break-all font-mono text-[15px] text-text">{value}</p>
      </div>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copiar ${label.toLowerCase()}`}
        className={buttonClass('ghost', 'shrink-0 self-start sm:self-auto')}
      >
        <span className="cp-btn-label">Copiar</span>
      </button>
    </div>
  );
}

/** Link e código vivem só neste estado do React: nada de storage, URL, console ou analytics. */
export function ReleaseBlock({ release, focusOnMount = false }: { release: ReleaseViewDto; focusOnMount?: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnMount) requestAnimationFrame(() => headingRef.current?.focus());
  }, [focusOnMount]);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  // Só depois de montar no cliente: `window.location.origin` não existe no servidor.
  const [origin] = useState(() => window.location.origin);
  const path = releaseHref(release.url, origin);
  const expires = new Date(release.expiresAt).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  return (
    <section aria-labelledby="liberacao" className="border-t border-line-strong pt-6">
      <h2
        id="liberacao"
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-2xl font-semibold tracking-[-0.01em] outline-none"
      >
        Liberação do certificado
      </h2>
      <div className="mt-4">
        <Alert tone="danger">Guarde: o código só aparece agora. Se você sair desta página, precisará gerar um novo par, que invalida este.</Alert>
      </div>
      <div className="mt-6 flex flex-col gap-4">
        {path ? (
          <CopyRow label="Link" value={origin + path} onCopied={() => setCopied('link')} />
        ) : (
          <Alert tone="danger">
            Não foi possível montar o link de liberação. Use o código abaixo e gere um novo link se precisar.
          </Alert>
        )}
        <CopyRow label="Código" value={release.code} onCopied={() => setCopied('code')} />
      </div>
      <p role="status" aria-live="polite" className="mt-3 min-h-5 text-[13px] text-ok">
        {copied ? (copied === 'link' ? 'Link copiado' : 'Código copiado') : ''}
      </p>
      <p className="mt-1 text-[13px] text-faint">Válido até {expires}.</p>
      {path ? (
        <a href={path} className={buttonClass('primary', 'mt-6')}>
          <span className="cp-btn-label">Liberar agora</span>
          <ArrowIcon />
        </a>
      ) : null}
    </section>
  );
}
