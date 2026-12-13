import { describe, expect, it } from 'vitest';
import { formatDatePt, formatScore, pluralTimes, safeHttpsUrl } from './verify-view';

describe('verify-view', () => {
  it('safeHttpsUrl só aceita https sem credenciais', () => {
    expect(safeHttpsUrl('https://github.com/a/b')).toBe('https://github.com/a/b');
    for (const bad of ['http://x.com', 'javascript:alert(1)', 'data:text/html,x', 'https://u:p@x.com', 'lixo', ''])
      expect(safeHttpsUrl(bad)).toBeNull();
  });
  it('formata data em pt-BR (UTC) e nota', () => {
    expect(formatDatePt('2026-12-12T10:00:00.000Z')).toBe('12 de dezembro de 2026');
    expect(formatScore(82.5)).toBe('82,5');
  });
  it('singular e plural', () => {
    expect(pluralTimes(1)).toBe('Verificado 1 vez');
    expect(pluralTimes(0)).toBe('Verificado 0 vezes');
    expect(pluralTimes(7)).toBe('Verificado 7 vezes');
  });
});
