'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';

type Props = {
  /** Ex.: "Guarde este código" / "Guarde o novo código". */
  title: string;
  /** O código fica só em memória (estado do pai); nunca em storage nem na URL. */
  code: string;
  continueLabel: string;
  onContinue: () => void;
};

type CopyState = 'idle' | 'copied' | 'failed';

/** Mostra o código de recuperação uma única vez e só libera o avanço depois da confirmação. */
export function RecoveryCodeStep({ title, code, continueLabel, onContinue }: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const codeRef = useRef<HTMLElement>(null);
  const [saved, setSaved] = useState(false);
  const [copy, setCopy] = useState<CopyState>('idle');
  const checkId = useId();
  const warnId = useId();

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function selectCode() {
    const el = codeRef.current;
    const sel = window.getSelection();
    if (!el || !sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopy('copied');
    } catch {
      selectCode();
      setCopy('failed');
    }
  }

  return (
    <section aria-labelledby={`${checkId}-title`} className="flex flex-col gap-6">
      <Reveal i={3}>
        <h2
          id={`${checkId}-title`}
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-2xl font-semibold tracking-[-0.01em] outline-none"
        >
          {title}
        </h2>
      </Reveal>

      <Reveal i={4}>
        <div className="flex flex-col gap-3 border-y border-line py-6">
          <code
            ref={codeRef}
            data-testid="recovery-code"
            className="block select-all break-all text-center font-mono text-[clamp(22px,7vw,32px)] font-semibold tracking-[0.08em] text-text"
          >
            {code}
          </code>
          <div className="flex items-center justify-center gap-3">
            <Button variant="ghost" onClick={() => void onCopy()} className="!min-h-11 !px-5 !py-2 !text-sm">
              Copiar
            </Button>
            <span role="status" aria-live="polite" className="min-h-5 text-sm text-muted">
              {copy === 'copied' ? 'Código copiado.' : null}
              {copy === 'failed'
                ? 'Não foi possível copiar. O código está selecionado: copie manualmente.'
                : null}
            </span>
          </div>
        </div>
      </Reveal>

      <Reveal i={5} as="p" className="text-sm leading-relaxed text-muted" >
        <span id={warnId}>
          Este código aparece só uma vez e é o único jeito de recuperar sua senha sem falar com o
          suporte. Guarde-o em um gerenciador de senhas ou anote em lugar seguro.
        </span>
      </Reveal>

      <Reveal i={6}>
        <label
          htmlFor={checkId}
          className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium"
        >
          <input
            id={checkId}
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            aria-describedby={warnId}
            className="size-5 shrink-0 cursor-pointer accent-accent"
          />
          Guardei o código
        </label>
      </Reveal>

      <Reveal i={7}>
        <Button disabled={!saved} onClick={onContinue} className="w-full">
          {continueLabel}
        </Button>
      </Reveal>
    </section>
  );
}
