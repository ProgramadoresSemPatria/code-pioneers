'use client';

import { useEffect, useRef } from 'react';
import type { ClipboardEvent, FormEvent } from 'react';
import { FastTypingWindow, insertedChars } from './detect';
import { beaconSend, createIntegrityQueue, type ClientEvent } from './queue';

const FLUSH_MS = 10_000;

export function useIntegrityCapture(o: { assessmentId?: string; enabled: boolean }) {
  const { assessmentId, enabled } = o;
  const queueRef = useRef<ReturnType<typeof createIntegrityQueue> | null>(null);
  const windowRef = useRef(new FastTypingWindow());
  const lastLen = useRef<Map<EventTarget, number>>(new Map());
  const hiddenAt = useRef<number | null>(null);

  const add = (type: ClientEvent['type'], payload: ClientEvent['payload']) => {
    queueRef.current?.push({
      type,
      payload,
      occurredAt: new Date().toISOString(),
      ...(assessmentId ? { assessmentId } : {}),
    });
  };
  const addRef = useRef(add);
  addRef.current = add;

  useEffect(() => {
    if (!enabled) return;
    const queue = createIntegrityQueue({ send: beaconSend });
    queueRef.current = queue;

    const closeBlur = () => {
      if (hiddenAt.current === null) return;
      const durationMs = Math.max(0, Date.now() - hiddenAt.current);
      hiddenAt.current = null;
      addRef.current('tab_blur', { durationMs });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current ??= Date.now();
      else closeBlur();
    };
    const onPageHide = () => {
      closeBlur();
      queue.flush();
    };
    const timer = setInterval(() => queue.flush(), FLUSH_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      closeBlur();
      queue.flush();
      queueRef.current = null;
    };
  }, [enabled]);

  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    if (!enabled) return;
    addRef.current('paste', { length: e.clipboardData.getData('text').length });
  };

  const onInput = (e: FormEvent<HTMLElement>) => {
    if (!enabled) return;
    const target = e.target as HTMLTextAreaElement | HTMLInputElement;
    if (typeof target.value !== 'string') return;
    const prev = lastLen.current.get(target);
    const len = target.value.length;
    lastLen.current.set(target, len);
    const inputType = (e.nativeEvent as InputEvent).inputType;
    const viaPaste = inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
    const inserted = insertedChars({ prevLen: prev, newLen: len, data: (e.nativeEvent as InputEvent).data });
    if (inserted <= 0) return;
    const hit = windowRef.current.push(inserted, viaPaste);
    if (hit) addRef.current('fast_typing', { chars: hit.chars, ms: hit.ms });
  };

  return { bind: { onPaste, onInput } };
}
