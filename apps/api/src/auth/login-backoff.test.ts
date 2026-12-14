import { describe, expect, it } from 'vitest';
import { LOGIN_ACCOUNT_FREE_FAILURES, LOGIN_FREE_FAILURES, LOGIN_MAX_DELAY_MINUTES, delayMinutesAfter, loginDelayMinutes } from './login-backoff';

describe('loginDelayMinutes', () => {
  it('constantes: 5 falhas livres, teto de 15 minutos', () => {
    expect(LOGIN_FREE_FAILURES).toBe(5);
    expect(LOGIN_MAX_DELAY_MINUTES).toBe(15);
  });

  it('sem atraso até 4 falhas', () => {
    for (const n of [0, 1, 2, 3, 4]) expect(loginDelayMinutes(n)).toBe(0);
  });

  it('a partir da 5ª falha: 1, 2, 4, 8 minutos', () => {
    expect([5, 6, 7, 8].map(loginDelayMinutes)).toEqual([1, 2, 4, 8]);
  });

  it('respeita o teto de 15 minutos, mesmo com contagens enormes', () => {
    expect(loginDelayMinutes(9)).toBe(15);
    expect(loginDelayMinutes(10_000)).toBe(15);
  });
});

describe('loginDelayMinutes com limiar da conta', () => {
  it('teto global: 50 falhas acumuladas, mesmo backoff a partir daí', () => {
    expect(LOGIN_ACCOUNT_FREE_FAILURES).toBe(50);
    expect(delayMinutesAfter(49, LOGIN_ACCOUNT_FREE_FAILURES)).toBe(0);
    expect([50, 51, 52, 53, 54].map((n) => delayMinutesAfter(n, LOGIN_ACCOUNT_FREE_FAILURES))).toEqual([1, 2, 4, 8, 15]);
  });
});
