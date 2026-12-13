/** Falhas por conta + IP sem atraso; a partir da seguinte, o atraso começa em 1 minuto e dobra (ADR 0021). */
export const LOGIN_FREE_FAILURES = 5;
/** Falhas acumuladas de TODOS os IPs numa conta antes de ela inteira entrar em atraso (teto contra botnet). */
export const LOGIN_ACCOUNT_FREE_FAILURES = 50;
export const LOGIN_MAX_DELAY_MINUTES = 15;
/** Limita o expoente para a conta nunca estourar, mesmo com milhares de falhas. */
export const LOGIN_MAX_EXPONENT = 10;

/**
 * Atraso (em minutos) depois de `failures` falhas: 0 abaixo de `freeFailures`; depois 1, 2, 4, 8 e teto de 15.
 * Vale para o contador por IP (`LOGIN_FREE_FAILURES`) e para o da conta (`LOGIN_ACCOUNT_FREE_FAILURES`).
 */
export function delayMinutesAfter(failures: number, freeFailures: number): number {
  if (failures < freeFailures) return 0;
  const exponent = Math.min(failures - freeFailures, LOGIN_MAX_EXPONENT);
  return Math.min(2 ** exponent, LOGIN_MAX_DELAY_MINUTES);
}

/** Atraso por IP (mesmo contrato de antes): 0 até 4 falhas; 1, 2, 4, 8 e teto de 15. */
export function loginDelayMinutes(failures: number): number {
  return delayMinutesAfter(failures, LOGIN_FREE_FAILURES);
}
