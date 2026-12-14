import { describe, expect, it } from 'vitest';
import { resolveAiModel, resolveAiMode, resolveGeminiApiKey } from './ai-mode';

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
    expect(resolveAiModel({ AI_MODE: 'live', AI_MODEL: 'gemini-3.8-flash' })).toBe('gemini-3.8-flash');
  });

  it('mock devolve "mock" e ignora AI_MODEL', () => {
    expect(resolveAiModel({ AI_MODE: 'mock' })).toBe('mock');
    expect(resolveAiModel({ AI_MODE: 'mock', AI_MODEL: 'qualquer' })).toBe('mock');
  });

  it('modo inválido continua falhando fechado', () => {
    expect(() => resolveAiModel({ AI_MODE: 'x', AI_MODEL: 'm' })).toThrow('AI_MODE deve ser live ou mock');
  });
});

describe('resolveGeminiApiKey (falha no boot, não no primeiro job)', () => {
  it('live exige GEMINI_API_KEY (ausente ou vazia lança com mensagem clara)', () => {
    for (const GEMINI_API_KEY of [undefined, '', '   ']) {
      expect(() => resolveGeminiApiKey({ AI_MODE: 'live', GEMINI_API_KEY })).toThrow(
        'GEMINI_API_KEY é obrigatória quando AI_MODE=live',
      );
    }
  });

  it('live devolve a chave sem espaços nas pontas', () => {
    expect(resolveGeminiApiKey({ AI_MODE: 'live', GEMINI_API_KEY: ' k-123 ' })).toBe('k-123');
  });

  it('mock não exige chave e devolve undefined', () => {
    expect(resolveGeminiApiKey({ AI_MODE: 'mock' })).toBeUndefined();
    expect(resolveGeminiApiKey({ AI_MODE: 'mock', GEMINI_API_KEY: 'k' })).toBeUndefined();
  });

  it('AI_MODE inválido lança antes de olhar a chave', () => {
    expect(() => resolveGeminiApiKey({ AI_MODE: 'x', GEMINI_API_KEY: 'k' })).toThrow(
      'AI_MODE deve ser live ou mock',
    );
  });
});
