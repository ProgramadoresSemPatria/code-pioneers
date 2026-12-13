/** Falhas de senha sem atraso; a partir da seguinte, o atraso começa em 1 minuto e dobra (ADR 0021). */
export const LOGIN_FREE_FAILURES = 5;
export const LOGIN_MAX_DELAY_MINUTES = 15;
/** Limita o expoente para a conta nunca estourar, mesmo com milhares de falhas. */
export const LOGIN_MAX_EXPONENT = 10;

/** Atraso (em minutos) depois de `failures` falhas seguidas: 0 até 4; 1, 2, 4, 8 e teto de 15. */
export function loginDelayMinutes(failures: number): number {
  if (failures < LOGIN_FREE_FAILURES) return 0;
  const exponent = Math.min(failures - LOGIN_FREE_FAILURES, LOGIN_MAX_EXPONENT);
  return Math.min(2 ** exponent, LOGIN_MAX_DELAY_MINUTES);
}
