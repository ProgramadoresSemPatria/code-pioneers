import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/canonical-json.ts';

describe('canonicalize', () => {
  it('ordena chaves recursivamente, sem espaços', () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe(
      '{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}',
    );
  });

  it('lança erro em undefined (topo, aninhado, em array)', () => {
    expect(() => canonicalize(undefined)).toThrow(/undefined/);
    expect(() => canonicalize({ a: undefined })).toThrow(/undefined/);
    expect(() => canonicalize({ a: { b: undefined } })).toThrow(/undefined/);
    expect(() => canonicalize([1, undefined])).toThrow(/undefined/);
  });

  it.each([NaN, Infinity, -Infinity])('lança erro em %s', (n) => {
    expect(() => canonicalize(n)).toThrow(/finito/);
    expect(() => canonicalize({ a: [n] })).toThrow(/finito/);
  });

  it('aceita null, booleanos, strings com aspas/unicode e arrays vazios', () => {
    expect(canonicalize(null)).toBe('null');
    expect(canonicalize([true, false, []])).toBe('[true,false,[]]');
    const s = 'a"b ção 😀 \\ \n';
    expect(canonicalize({ s })).toBe(JSON.stringify({ s }));
  });

  it('rejeita Date, Map, Set e instância de classe', () => {
    class Foo {}
    for (const v of [new Date(), new Map(), new Set(), new Foo()]) {
      expect(() => canonicalize(v)).toThrow(/objetos simples/);
      expect(() => canonicalize({ v })).toThrow(/objetos simples/);
    }
  });

  it('rejeita função e Symbol, no topo e como valor de chave', () => {
    for (const v of [() => 1, Symbol('x')]) {
      expect(() => canonicalize(v)).toThrow(/não é permitido/);
      expect(() => canonicalize({ v })).toThrow(/não é permitido/);
    }
  });

  it('rejeita array esparso', () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(() => canonicalize([, 1])).toThrow(/undefined/);
    expect(() => canonicalize(new Array(2))).toThrow(/undefined/);
  });

  it('aceita objeto sem protótipo', () => {
    expect(canonicalize(Object.assign(Object.create(null), { b: 1, a: 2 }))).toBe('{"a":2,"b":1}');
  });
});
