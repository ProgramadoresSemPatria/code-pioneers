import { describe, expect, it } from 'vitest';
import {
  classifySeverity,
  computeIntegrityLevel,
  type IntegrityType,
  type Severity,
} from '../src/integrity.ts';

describe('classifySeverity', () => {
  it.each([
    [0, 'LOW'],
    [49, 'LOW'],
    [50, 'MED'],
    [299, 'MED'],
    [300, 'HIGH'],
    [1000, 'HIGH'],
  ] as const)('paste com length=%i → %s', (length, expected) => {
    expect(classifySeverity({ type: 'paste', payload: { length } })).toBe(expected);
  });

  it.each([
    [0, 'LOW'],
    [9999, 'LOW'],
    [10000, 'MED'],
    [59999, 'MED'],
    [60000, 'HIGH'],
    [120000, 'HIGH'],
  ] as const)('tab_blur com durationMs=%i → %s', (durationMs, expected) => {
    expect(classifySeverity({ type: 'tab_blur', payload: { durationMs } })).toBe(expected);
  });

  it.each(['fast_typing', 'similarity', 'inconsistency'] as const satisfies readonly IntegrityType[])(
    '%s sempre classifica como MED',
    (type) => {
      expect(classifySeverity({ type, payload: {} })).toBe('MED');
    },
  );

  it('lança RangeError para entradas numéricas inválidas ou ausentes em paste e tab_blur', () => {
    expect(() => classifySeverity({ type: 'paste', payload: { length: -1 } })).toThrow(RangeError);
    expect(() => classifySeverity({ type: 'paste', payload: { length: Number.NaN } })).toThrow(
      RangeError,
    );
    expect(() =>
      classifySeverity({ type: 'paste', payload: { length: Number.POSITIVE_INFINITY } }),
    ).toThrow(RangeError);
    expect(() => classifySeverity({ type: 'paste', payload: {} })).toThrow(RangeError);

    expect(() => classifySeverity({ type: 'tab_blur', payload: { durationMs: -1 } })).toThrow(
      RangeError,
    );
    expect(() =>
      classifySeverity({ type: 'tab_blur', payload: { durationMs: Number.NaN } }),
    ).toThrow(RangeError);
    expect(() =>
      classifySeverity({ type: 'tab_blur', payload: { durationMs: Number.NEGATIVE_INFINITY } }),
    ).toThrow(RangeError);
    expect(() => classifySeverity({ type: 'tab_blur', payload: {} })).toThrow(RangeError);
  });
});

describe('computeIntegrityLevel', () => {
  it.each<[readonly Severity[], 'high' | 'medium' | 'low']>([
    [[], 'high'],
    [['LOW', 'LOW', 'LOW'], 'high'], // 3 pts
    [['MED'], 'high'], // 3 pts
    [['MED', 'LOW'], 'medium'], // 4 pts
    [['HIGH', 'HIGH', 'LOW', 'LOW'], 'medium'], // 12 pts
    [['MED', 'MED', 'MED', 'MED'], 'medium'], // 12 pts
    [['HIGH', 'HIGH', 'MED'], 'low'], // 13 pts
  ])('severidades %j → %s', (severities, expected) => {
    expect(computeIntegrityLevel(severities)).toBe(expected);
  });
});
