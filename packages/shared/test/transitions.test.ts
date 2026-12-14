import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_TRANSITIONS,
  CHECK_TRANSITIONS,
  ENROLLMENT_TRANSITIONS,
  InvalidTransitionError,
  assertTransition,
} from '../src/transitions.ts';

describe('assertTransition', () => {
  it('aceita as transições de matrícula permitidas', () => {
    expect(() => assertTransition('enrollment', 'IN_PROGRESS', 'ASSESSING')).not.toThrow();
    expect(() => assertTransition('enrollment', 'ASSESSING', 'APPROVED')).not.toThrow();
    expect(() => assertTransition('enrollment', 'ASSESSING', 'FAILED')).not.toThrow();
    expect(() => assertTransition('enrollment', 'APPROVED', 'CERTIFIED')).not.toThrow();
    expect(() => assertTransition('enrollment', 'CERTIFIED', 'REVOKED')).not.toThrow();
  });

  it('recusa transições de matrícula inválidas', () => {
    expect(() => assertTransition('enrollment', 'FAILED', 'IN_PROGRESS')).toThrow(
      InvalidTransitionError,
    );
    expect(() => assertTransition('enrollment', 'IN_PROGRESS', 'CERTIFIED')).toThrow(
      InvalidTransitionError,
    );
    expect(() => assertTransition('enrollment', 'APPROVED', 'REVOKED')).toThrow(
      InvalidTransitionError,
    );
  });

  it('segue a tabela de avaliação', () => {
    expect(() => assertTransition('assessment', 'FAILED_AI', 'AWAITING_AI')).not.toThrow();
    expect(() => assertTransition('assessment', 'PENDING', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertTransition('assessment', 'AWAITING_AI', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertTransition('assessment', 'COMPLETED', 'AWAITING_AI')).toThrow(
      InvalidTransitionError,
    );
  });

  it('a mensagem do erro traz tipo, origem e destino', () => {
    expect(() => assertTransition('enrollment', 'FAILED', 'APPROVED')).toThrow(
      /enrollment.*FAILED.*APPROVED/,
    );
  });

  it('estados finais não têm saída', () => {
    expect(ENROLLMENT_TRANSITIONS.FAILED).toEqual([]);
    expect(ENROLLMENT_TRANSITIONS.REVOKED).toEqual([]);
    expect(ASSESSMENT_TRANSITIONS.COMPLETED).toEqual([]);
  });

  it('chaves herdadas do Object (__proto__, constructor) viram InvalidTransitionError', () => {
    for (const from of ['__proto__', 'constructor', 'toString']) {
      expect(() => assertTransition('enrollment', from as never, 'FAILED')).toThrow(
        InvalidTransitionError,
      );
      expect(() => assertTransition('assessment', from as never, 'COMPLETED')).toThrow(
        InvalidTransitionError,
      );
    }
  });

  it('checagem: PENDING -> DONE | FAILED_AI; finais sem saída', () => {
    expect(CHECK_TRANSITIONS).toEqual({ PENDING: ['DONE', 'FAILED_AI'], DONE: [], FAILED_AI: [] });
    expect(() => assertTransition('check', 'PENDING', 'DONE')).not.toThrow();
    expect(() => assertTransition('check', 'PENDING', 'FAILED_AI')).not.toThrow();
    expect(() => assertTransition('check', 'DONE', 'PENDING')).toThrow(InvalidTransitionError);
    expect(() => assertTransition('check', 'FAILED_AI', 'DONE')).toThrow(InvalidTransitionError);
    expect(() => assertTransition('check', '__proto__' as never, 'DONE')).toThrow(
      InvalidTransitionError,
    );
  });
});
