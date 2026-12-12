import { describe, expect, it } from 'vitest';
import { redactBodyForLog, redactSensitiveText } from './redact-log';

describe('redact-log', () => {
  it('mascara token e code no body sem alterar outros campos', () => {
    const out = redactBodyForLog({
      token: 'abc123secretToken',
      code: 'ABCD-EFGH-JKMN',
      enrollmentId: 'enr-1',
    });
    expect(out).toEqual({
      token: '[REDACTED]',
      code: '[REDACTED]',
      enrollmentId: 'enr-1',
    });
  });

  it('mascara o path completo /certificado/liberar/* e pares token/code em strings de log', () => {
    const raw =
      'erro ao acessar https://cert.example/certificado/liberar/SecretToken43CharsLong body={"token":"SecretToken","code":"ABCD-EFGH-JKMN"}';
    const clean = redactSensitiveText(raw);
    expect(clean).toContain('/certificado/liberar/[REDACTED]');
    expect(clean).toContain('"token":"[REDACTED]"');
    expect(clean).toContain('"code":"[REDACTED]"');
    expect(clean).not.toContain('SecretToken');
    expect(clean).not.toContain('ABCD-EFGH-JKMN');
  });
});
