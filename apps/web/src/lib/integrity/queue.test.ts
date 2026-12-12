import { describe, expect, it, vi } from 'vitest';
import { integrityEventsSchema } from '@cp/shared/dto/integrity';
import { createIntegrityQueue, type ClientEvent } from './queue';

const ev = (i: number): ClientEvent => ({
  type: 'paste',
  payload: { length: i },
  occurredAt: new Date(0).toISOString(),
});

describe('createIntegrityQueue', () => {
  it('[FR 5] divide 120 eventos em lotes de 50, 50 e 20', () => {
    const send = vi.fn(() => true);
    const q = createIntegrityQueue({ send });
    for (let i = 0; i < 120; i++) q.push(ev(i));
    expect(q.size()).toBe(120);
    q.flush();
    const bodies = send.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(bodies.map((b) => (JSON.parse(b) as { events: unknown[] }).events.length)).toEqual([50, 50, 20]);
    for (const b of bodies) expect(integrityEventsSchema.safeParse(JSON.parse(b)).success).toBe(true);
    expect(q.size()).toBe(0);
  });

  it('flush vazio não envia', () => {
    const send = vi.fn(() => true);
    createIntegrityQueue({ send }).flush();
    expect(send).not.toHaveBeenCalled();
  });

  it('send que lança não quebra e esvazia a fila', () => {
    const q = createIntegrityQueue({
      send: () => {
        throw new Error('x');
      },
    });
    q.push(ev(1));
    expect(() => q.flush()).not.toThrow();
    expect(q.size()).toBe(0);
  });

  it('send que rejeita não gera rejeição não tratada', () => {
    const q = createIntegrityQueue({ send: () => Promise.reject(new Error('x')) });
    q.push(ev(1));
    expect(() => q.flush()).not.toThrow();
  });
});
