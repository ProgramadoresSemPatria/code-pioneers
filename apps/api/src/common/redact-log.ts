const SENSITIVE_KEYS = new Set(['token', 'code', 'password', 'recoveryCode']);

/**
 * Mascara campos sensíveis (`token`, `code`, `password`, `recoveryCode`) em objetos de body antes de logar.
 */
export function redactBodyForLog(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    out[key] = SENSITIVE_KEYS.has(key) ? '[REDACTED]' : value;
  }
  return out;
}

/**
 * Mascara tokens/códigos de liberação e o path completo `/certificado/liberar/*` em mensagens de log (ADR 0010).
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/\/certificado\/liberar\/[^\s"'?&#]+/gi, '/certificado/liberar/[REDACTED]')
    .replace(/"(token|code|password|recoveryCode)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"')
    .replace(/\b(token|code)=([^\s&"']+)/gi, '$1=[REDACTED]');
}
