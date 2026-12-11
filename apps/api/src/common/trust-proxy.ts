/**
 * `TRUST_PROXY` = número de proxies confiáveis à frente da API (ex.: "1"). Vazio, ausente ou "0" = desligado.
 * Qualquer outro valor (inclusive "true") é recusado: confiar em todo X-Forwarded-For deixa o IP forjável.
 */
export function parseTrustProxy(value: string | undefined): number | false {
  const v = (value ?? '').trim();
  if (v === '') return false;
  if (!/^\d{1,2}$/.test(v)) {
    throw new Error('TRUST_PROXY inválida: use o número de proxies confiáveis (ex.: 1) ou deixe vazia.');
  }
  const hops = Number(v);
  return hops === 0 ? false : hops;
}
