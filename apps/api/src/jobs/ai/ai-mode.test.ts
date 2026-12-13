import { describe, expect, it } from 'vitest';
import { resolveAiModel, resolveAiMode, resolveAiProvider } from './ai-mode';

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

describe('resolveAiModel', () => {
  it('live exige AI_MODEL (ausente ou vazio lança com mensagem clara)', () => {
    for (const AI_MODEL of [undefined, '', '   ']) {
      expect(() => resolveAiModel({ AI_MODE: 'live', AI_MODEL })).toThrow('AI_MODEL é obrigatório quando AI_MODE=live');
    }
  });

  it('live devolve o modelo informado', () => {
    expect(resolveAiModel({ AI_MODE: 'live', AI_MODEL: 'claude-opus-5-5' })).toBe('claude-opus-5-5');
  });

  it('mock devolve "mock" e ignora AI_MODEL', () => {
    expect(resolveAiModel({ AI_MODE: 'mock' })).toBe('mock');
    expect(resolveAiModel({ AI_MODE: 'mock', AI_MODEL: 'qualquer' })).toBe('mock');
  });

  it('modo inválido continua falhando fechado', () => {
    expect(() => resolveAiModel({ AI_MODE: 'x', AI_MODEL: 'm' })).toThrow('AI_MODE deve ser live ou mock');
  });
});

describe('resolveAiProvider', () => {
  it('ausente ou vazio usa gemini (free tier)', () => {
    expect(resolveAiProvider({})).toBe('gemini');
    expect(resolveAiProvider({ AI_PROVIDER: '' })).toBe('gemini');
    expect(resolveAiProvider({ AI_PROVIDER: '  ' })).toBe('gemini');
  });

  it('aceita anthropic e gemini', () => {
    expect(resolveAiProvider({ AI_PROVIDER: 'anthropic' })).toBe('anthropic');
    expect(resolveAiProvider({ AI_PROVIDER: 'gemini' })).toBe('gemini');
  });

  it('valor desconhecido lança com mensagem clara (falha no boot)', () => {
    for (const AI_PROVIDER of ['grok', 'Gemini', 'openai']) {
      expect(() => resolveAiProvider({ AI_PROVIDER })).toThrow(
        'AI_PROVIDER deve ser anthropic ou gemini',
      );
    }
  });
});
