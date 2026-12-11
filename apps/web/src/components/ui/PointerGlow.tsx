'use client';

import { useRef } from 'react';
import { usePointerGlow } from './usePointerGlow';

/** Brilho radial fixo que segue o cursor (decorativo). */
export function PointerGlow() {
  const ref = useRef<HTMLDivElement>(null);
  usePointerGlow(ref);
  return <div ref={ref} className="cp-glow" aria-hidden="true" />;
}
