import { describe, expect, it } from 'vitest';
import { resolveAiMode } from './ai-mode';

describe('resolveAiMode (falha fechado)', () => {
  it('aceita live e mock', () => {
    expect(resolveAiMode({ AI_MODE: 'live' })).toBe('live');
    expect(resolveAiMode({ AI_MODE: 'mock', NODE_ENV: 'development' })).toBe('mock');
    expect(resolveAiMode({ AI_MODE: 'live', NODE_ENV: 'production' })).toBe('live');
  });

  it('ausente, vazio ou desconhecido lança', () => {
    for (const AI_MODE of [undefined, '', 'Live', 'mocks', ' mock', 'true']) {
      expect(() => resolveAiMode({ AI_MODE })).toThrow('AI_MODE deve ser live ou mock');
    }
  });

  it('mock em produção lança', () => {
    expect(() => resolveAiMode({ AI_MODE: 'mock', NODE_ENV: 'production' })).toThrow();
  });
});
