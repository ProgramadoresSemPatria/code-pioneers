import { describe, expect, it } from 'vitest';
import { redactSensitiveText } from './redact-log';

describe('redactSensitiveText', () => {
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
