'use client';

import { useEffect, type RefObject } from 'react';

/**
 * Grava --x/--y (px, coordenadas da janela) no elemento a cada movimento do mouse.
 * Ignora toque e caneta, respeita prefers-reduced-motion e [data-motion="quiet"],
 * (atributo no <html> ou na raiz do layout, ancestral do PointerGlow),
 * e agrupa as escritas em um requestAnimationFrame.
 */
export function usePointerGlow(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let x = 0;
    let y = 0;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || reduce.matches) return;
      if (el.closest('[data-motion="quiet"]')) return;
      x = e.clientX;
      y = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty('--x', `${x}px`);
        el.style.setProperty('--y', `${y}px`);
      });
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref]);
}
