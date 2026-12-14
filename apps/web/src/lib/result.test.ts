import { describe, expect, it, vi } from 'vitest';
import { certificateLinks, formatScore, levelLabel, releaseHref, resultErrorMessage, stageRows } from './result';

const breakdown = { exam: 16, practical: 12, interview: 30, tracking: 7.5 };

describe('stageRows', () => {
  it('devolve as 4 etapas na ordem, com nota, máximo, mínimo e % do mínimo', () => {
    const rows = stageRows(breakdown);
    expect(rows.map((r) => r.stage)).toEqual(['exam', 'practical', 'interview', 'tracking']);
    expect(rows[0]).toMatchObject({ label: 'Prova', score: 16, max: 20, min: 10, minPercent: 50, belowMin: false });
    expect(rows[1]).toMatchObject({ label: 'Desafio prático', min: 15, belowMin: true });
    expect(rows[3]).toMatchObject({ belowMin: false, minPercent: 50 });
  });

  it('filtra só as etapas pedidas (reprovado)', () => {
    expect(stageRows(breakdown, ['practical']).map((r) => r.stage)).toEqual(['practical']);
  });
});

describe('formatScore / levelLabel', () => {
  it('usa vírgula decimal e omite .0', () => {
    expect(formatScore(7.5)).toBe('7,5');
    expect(formatScore(16)).toBe('16');
  });
  it('nomeia os níveis', () => {
    expect(levelLabel('approved')).toBe('Aprovado');
    expect(levelLabel('distinction')).toBe('Aprovado com distinção');
    expect(levelLabel(null)).toBe('');
  });
});

describe('resultErrorMessage', () => {
  it('mapeia por code e cai num texto genérico', () => {
    expect(resultErrorMessage('NETWORK')).toMatch(/conexão/i);
    expect(resultErrorMessage('INVALID_TRANSITION')).toMatch(/ainda não/i);
    expect(resultErrorMessage('NOT_FOUND')).toMatch(/não encontramos/i);
    expect(resultErrorMessage('ASSESSMENTS_PENDING')).toMatch(/alguma etapa ainda não terminou/i);
    expect(resultErrorMessage('TOO_MANY_REQUESTS')).toBe('Muitas tentativas. Aguarde um minuto e tente de novo.');
    expect(resultErrorMessage('XYZ')).toMatch(/tente de novo/i);
  });
});

describe('releaseHref', () => {
  const origin = 'https://app.exemplo.com';
  const token = 'A'.repeat(43);
  const path = `/certificado/liberar#${token}`;

  it('mesma origem e caminho esperado → caminho relativo com o fragmento', () => {
    expect(releaseHref(origin + path, origin)).toBe(path);
    expect(releaseHref(`http://localhost:3000${path}`, 'http://localhost:3000')).toBe(path);
  });
  it('token base64url com - e _ é aceito', () => {
    const t = `${'a-_'.repeat(14)}ab`.slice(0, 43);
    expect(releaseHref(`${origin}/certificado/liberar#${t}`, origin)).toBe(`/certificado/liberar#${t}`);
  });
  it('host externo → null', () => {
    expect(releaseHref(`https://evil.example${path}`, origin)).toBeNull();
    expect(releaseHref(`https://app.exemplo.com.evil.example${path}`, origin)).toBeNull();
  });
  it('outra porta ou outro protocolo → null', () => {
    expect(releaseHref(`http://localhost:4000${path}`, 'http://localhost:3000')).toBeNull();
    expect(releaseHref(`http://app.exemplo.com${path}`, origin)).toBeNull();
  });
  it('com query → null', () => {
    expect(releaseHref(`${origin}/certificado/liberar?x#${token}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar?#${token}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar#${token}?x`, origin)).toBeNull();
  });
  it('token no path (formato antigo) ou sem fragmento → null', () => {
    expect(releaseHref(`${origin}/certificado/liberar/${token}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar#`, origin)).toBeNull();
  });
  it('credenciais na URL → null', () => {
    expect(releaseHref(`https://u:p@app.exemplo.com${path}`, origin)).toBeNull();
  });
  it('caminho errado → null', () => {
    expect(releaseHref(`${origin}/outra#${token}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar/extra#${token}`, origin)).toBeNull();
  });
  it('token com tamanho errado ou caractere inválido → null', () => {
    expect(releaseHref(`${origin}/certificado/liberar#${'A'.repeat(42)}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar#${'A'.repeat(44)}`, origin)).toBeNull();
    expect(releaseHref(`${origin}/certificado/liberar#${'A'.repeat(42)}!`, origin)).toBeNull();
  });
  it('entrada que não é URL → null', () => {
    expect(releaseHref('não é url', origin)).toBeNull();
  });
  it('funciona sem URL.parse (Safari 17)', () => {
    class NoParseURL extends URL {
      static parse = undefined as unknown as typeof URL.parse;
    }
    vi.stubGlobal('URL', NoParseURL);
    try {
      expect(releaseHref(origin + path, origin)).toBe(path);
      expect(releaseHref('não é url', origin)).toBeNull();
      expect(releaseHref(`https://evil.example${path}`, origin)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('certificateLinks', () => {
  it('monta o link de verificação e o do PDF para um código válido', () => {
    expect(certificateLinks('TLFS26-147A-DGKP-SWZD')).toEqual({
      code: 'TLFS26-147A-DGKP-SWZD',
      verifyHref: '/verify/TLFS26-147A-DGKP-SWZD',
      pdfHref: '/api/certificates/TLFS26-147A-DGKP-SWZD/pdf',
    });
  });

  it.each(['', 'abc', 'TLFS26-147A-DGKP-SWZE', '../../x', 'TLFS26-147A-DGKP-SWZD/..', 'javascript:alert(1)', 'tlfs26-147a-dgkp-swzd'])(
    'recusa %j',
    (code) => {
      expect(certificateLinks(code)).toBeNull();
    },
  );
});
