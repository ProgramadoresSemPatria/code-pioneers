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

describe('redactSensitiveText: token no fragmento (ADR 0027)', () => {
  it('mascara /certificado/liberar#<token>', () => {
    const token = 'A'.repeat(20) + '-_' + 'b'.repeat(21);
    const clean = redactSensitiveText(`abriu https://cert.example/certificado/liberar#${token} ok`);
    expect(clean).toContain('/certificado/liberar#[REDACTED]');
    expect(clean).not.toContain(token);
  });
});

describe('redactSensitiveText: header do proxy', () => {
  it('mascara x-proxy-auth em texto de log', () => {
    const clean = redactSensitiveText('headers x-proxy-auth: s3cr3t-valor, x-other: ok');
    expect(clean).not.toContain('s3cr3t-valor');
    expect(clean).toContain('x-proxy-auth: [REDACTED]');
  });
});
