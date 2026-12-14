'use client';

import Link from 'next/link';
import { useLayoutEffect, useRef } from 'react';

type Tab = 'login' | 'cadastro';
type Props = { active: Tab };

const TABS: Array<{ key: Tab; href: string; label: string }> = [
  { key: 'login', href: '/login', label: 'Entrar' },
  { key: 'cadastro', href: '/cadastro', label: 'Criar conta' },
];

// Cada tela tem a sua URL, então o componente remonta ao trocar de aba.
// Guardamos a última aba vista para o indicador deslizar a partir dela.
let lastActive: Tab | null = null;

export function AuthTabs({ active }: Props) {
  const navRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const from = lastActive;
    lastActive = active;
    if (!nav || !from || from === active) return;
    nav.dataset.active = from;
    void nav.offsetWidth; // aplica a posição de origem antes de animar
    nav.dataset.active = active;
  }, [active]);

  return (
    <nav
      ref={navRef}
      aria-label="Acesso"
      data-active={active}
      className="cp-tabs relative mb-8 grid grid-cols-2 border-b border-line"
    >
      {TABS.map((t) => {
        const current = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={current ? 'page' : undefined}
            className={[
              'flex min-h-12 items-center justify-center py-3.5 text-[15px] font-semibold transition-colors duration-200',
              current ? 'text-text' : 'text-muted hover:text-text',
            ].join(' ')}
          >
            {t.label}
          </Link>
        );
      })}
      <span
        aria-hidden="true"
        className="cp-tabs-ind absolute -bottom-px left-0 h-0.5 w-1/2 bg-accent"
      />
    </nav>
  );
}
