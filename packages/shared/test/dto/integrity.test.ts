import { describe, expect, it } from 'vitest';
import { integrityAcceptedSchema, integrityEventsSchema } from '../../src/dto/integrity.ts';

const ev = (o: object = {}) => ({
  type: 'paste',
  payload: { length: 400 },
  occurredAt: '2026-12-07T21:00:00.000Z',
  ...o,
});

describe('dto/integrity', () => {
  it('aceita 1..50 eventos dos tipos do cliente', () => {
    expect(integrityEventsSchema.safeParse({ events: [ev()] }).success).toBe(true);
    for (const type of ['paste', 'tab_blur', 'fast_typing']) {
      expect(integrityEventsSchema.safeParse({ events: [ev({ type })] }).success).toBe(true);
    }
    expect(integrityEventsSchema.safeParse({ events: Array(50).fill(ev()) }).success).toBe(true);
  });

  it('recusa 0 e 51 eventos', () => {
    expect(integrityEventsSchema.safeParse({ events: [] }).success).toBe(false);
    expect(integrityEventsSchema.safeParse({ events: Array(51).fill(ev()) }).success).toBe(false);
  });

  it('recusa similarity e inconsistency vindos do cliente', () => {
    for (const type of ['similarity', 'inconsistency']) {
      expect(integrityEventsSchema.safeParse({ events: [ev({ type })] }).success).toBe(false);
    }
  });

  it('não aceita severity enviada pelo cliente', () => {
    expect(integrityEventsSchema.safeParse({ events: [ev({ severity: 'LOW' })] }).success).toBe(false);
  });

  it('payload: só campos conhecidos e inteiros não negativos', () => {
    expect(
      integrityEventsSchema.safeParse({ events: [ev({ payload: { length: -1 } })] }).success,
    ).toBe(false);
    expect(
      integrityEventsSchema.safeParse({ events: [ev({ payload: { chars: 10, ms: 100 } })] }).success,
    ).toBe(true);
    expect(integrityEventsSchema.safeParse({ events: [ev({ payload: { x: 1 } })] }).success).toBe(
      false,
    );
  });

  it('integrityAcceptedSchema', () => {
    expect(integrityAcceptedSchema.safeParse({ accepted: 3 }).success).toBe(true);
  });
});
