/**
 * Mascara tokens/códigos de liberação e o fragmento `/certificado/liberar#<token>` (ADR 0027) e o path `/certificado/liberar/*` em mensagens de log (ADR 0010).
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/\/certificado\/liberar#[^\s"']+/gi, '/certificado/liberar#[REDACTED]')
    .replace(/\/certificado\/liberar\/[^\s"'?&#]+/gi, '/certificado/liberar/[REDACTED]')
    .replace(/"(token|code|password|recoveryCode)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"')
    .replace(/(x-proxy-auth"?\s*[:=]\s*"?)[^\s,"';]+/gi, '$1[REDACTED]')
    .replace(/\b(token|code)=([^\s&"']+)/gi, '$1=[REDACTED]');
}
