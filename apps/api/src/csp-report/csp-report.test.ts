import { describe, expect, it } from 'vitest';
import { summarizeCspReports } from './csp-report';

describe('summarizeCspReports', () => {
  it('formato antigo (application/csp-report): diretiva, origem bloqueada e caminho sem query', () => {
    const body = {
      'csp-report': {
        'document-uri': 'https://web.exemplo.com/aulas/abc?token=segredo#x',
        'violated-directive': 'script-src-elem',
        'effective-directive': 'script-src-elem',
        'blocked-uri': 'https://evil.exemplo.com/a.js?u=1',
        disposition: 'enforce',
      },
    };
    expect(summarizeCspReports(body)).toEqual([
      {
        directive: 'script-src-elem',
        blocked: 'https://evil.exemplo.com',
        document: '/aulas/abc',
        disposition: 'enforce',
      },
    ]);
  });

  it('formato Reporting API (application/reports+json): só itens csp-violation', () => {
    const body = [
      {
        type: 'csp-violation',
        url: 'https://web.exemplo.com/',
        body: {
          documentURL: 'https://web.exemplo.com/trilhas?x=1',
          effectiveDirective: 'img-src',
          blockedURL: 'data',
          disposition: 'report',
        },
      },
      { type: 'deprecation', body: { id: 'x' } },
    ];
    expect(summarizeCspReports(body)).toEqual([
      { directive: 'img-src', blocked: 'data', document: '/trilhas', disposition: 'report' },
    ]);
  });

  it('usa a 1ª palavra de violated-directive quando falta effective-directive', () => {
    const [v] = summarizeCspReports({
      'csp-report': { 'violated-directive': "script-src 'self'", 'blocked-uri': 'inline' },
    });
    expect(v).toMatchObject({ directive: 'script-src', blocked: 'inline' });
  });

  it('esquemas não http viram só o nome do esquema', () => {
    const [v] = summarizeCspReports({
      'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'data:image/png;base64,AAAA' },
    });
    expect(v?.blocked).toBe('data');
  });

  it('mascara o token da liberação no caminho', () => {
    const [v] = summarizeCspReports({
      'csp-report': {
        'effective-directive': 'img-src',
        'document-uri': 'https://web.exemplo.com/certificado/liberar/abc123',
      },
    });
    expect(v?.document).toBe('/certificado/liberar/[REDACTED]');
  });

  it('valores estranhos viram "unknown"/"other" e nunca passam crus', () => {
    const [v] = summarizeCspReports({
      'csp-report': {
        'effective-directive': 'x"; DROP TABLE',
        'blocked-uri': 'algo com espaço e "aspas"',
        'document-uri': 42,
        disposition: 'outra',
      },
    });
    expect(v).toEqual({ directive: 'unknown', blocked: 'other', document: 'unknown', disposition: 'unknown' });
  });

  it('corpo inválido → lista vazia; no máximo 10 violações', () => {
    expect(summarizeCspReports(null)).toEqual([]);
    expect(summarizeCspReports('x')).toEqual([]);
    expect(summarizeCspReports({})).toEqual([]);
    const many = Array.from({ length: 30 }, () => ({
      type: 'csp-violation',
      body: { effectiveDirective: 'img-src' },
    }));
    expect(summarizeCspReports(many)).toHaveLength(10);
  });
});
