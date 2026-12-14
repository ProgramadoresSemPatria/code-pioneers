import { describe, expect, it } from 'vitest';
import {
  CROCKFORD,
  TRAIL_CODE,
  checkChar,
  codePrefix,
  generatePublicCode,
  isValidPublicCode,
  normalizePublicCode,
  trailSlugSchema,
} from '../src/public-code.ts';

const fixed = (n: number) => new Uint8Array(n).map((_, i) => i * 7);
const SHAPE =
  /^TLFS26-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

// Índices 0..11 do corpo (12 chars, o último é o verificador) -> posição na string com hífens
// ("TLFS26-" = 7 chars; depois grupos de 4 separados por "-").
const strPos = (bodyIdx: number) => 7 + bodyIdx + Math.floor(bodyIdx / 4);

function replaceBodyChar(code: string, bodyIdx: number, ch: string): string {
  const p = strPos(bodyIdx);
  return code.slice(0, p) + ch + code.slice(p + 1);
}

// Troca os caracteres de corpo nas posições i e i+1 (índices do corpo, não da string).
function swapAdjacent(code: string, bodyIdx: number): string {
  const a = code[strPos(bodyIdx)]!;
  const b = code[strPos(bodyIdx + 1)]!;
  return replaceBodyChar(replaceBodyChar(code, bodyIdx, b), bodyIdx + 1, a);
}

const bodyOf = (code: string) => code.slice(7).replaceAll('-', '');
const format = (prefix: string, body12: string) =>
  `${prefix}-${body12.slice(0, 4)}-${body12.slice(4, 8)}-${body12.slice(8, 12)}`;

describe('trailSlugSchema / TRAIL_CODE', () => {
  it('mantém o schema das 3 trilhas', () => {
    expect(trailSlugSchema.options).toEqual(['full-stack-engineer', 'ai-engineer', 'data-engineer']);
  });
  it('mapeia as 3 trilhas', () => {
    expect(TRAIL_CODE).toEqual({ 'full-stack-engineer': 'FS', 'ai-engineer': 'AI', 'data-engineer': 'DE' });
  });
});

describe('codePrefix', () => {
  it('usa TL + trilha + ano UTC com 2 dígitos', () => {
    expect(codePrefix('ai-engineer', new Date('2026-12-07T21:00:00Z'))).toBe('TLAI26');
    expect(codePrefix('full-stack-engineer', new Date('2026-12-07T21:00:00Z'))).toBe('TLFS26');
    expect(codePrefix('data-engineer', new Date('2026-12-07T21:00:00Z'))).toBe('TLDE26');
  });
  it('vira o ano em UTC, não no fuso local', () => {
    // 23:30 em -03:00 já é 02:30Z do dia 1/1/2027
    expect(codePrefix('full-stack-engineer', new Date('2026-12-31T23:30:00-03:00'))).toBe('TLFS27');
    expect(codePrefix('full-stack-engineer', new Date('2027-01-01T00:30:00+03:00'))).toBe('TLFS26');
  });
});

describe('generatePublicCode', () => {
  it('gera o formato canônico e válido', () => {
    const code = generatePublicCode('TLFS26', fixed);
    expect(code).toMatch(SHAPE);
    expect(isValidPublicCode(code)).toBe(true);
    expect(bodyOf(code)[0]).toBe('0'); // byte 0 -> '0' (usado nos testes de O/0)
  });
  it('pede 11 bytes', () => {
    let asked = -1;
    generatePublicCode('TLDE26', (n) => {
      asked = n;
      return new Uint8Array(n);
    });
    expect(asked).toBe(11);
  });
  it('lança com prefixo inválido', () => {
    for (const p of ['TLXX26', 'TLFS2', 'TLFS266', 'tlfs26', 'XXFS26', '', 'TLFSAB']) {
      expect(() => generatePublicCode(p, fixed)).toThrow();
    }
  });
  it('1000 códigos com bytes aleatórios são todos válidos', () => {
    const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
    for (let i = 0; i < 1000; i++) {
      const code = generatePublicCode('TLAI26', rnd);
      expect(code).toMatch(/^TLAI26-/);
      expect(isValidPublicCode(code)).toBe(true);
    }
  });
});

describe('checkChar', () => {
  it('lança se não tiver 11 chars Crockford', () => {
    expect(() => checkChar('0123456789')).toThrow();
    expect(() => checkChar('0123456789AB')).toThrow();
    expect(() => checkChar('0123456789U')).toThrow();
    expect(() => checkChar('0123456789a')).toThrow();
    expect(() => checkChar('')).toThrow();
  });
  it('devolve um símbolo Crockford', () => {
    expect(CROCKFORD).toContain(checkChar('00000000000'));
  });
});

describe('detecção de erros', () => {
  const code = generatePublicCode('TLFS26', fixed);

  it('troca de 1 caractere em qualquer das 12 posições (inclusive verificador) é detectada', () => {
    for (let i = 0; i < 12; i++) {
      const original = code[strPos(i)]!;
      const others = [...CROCKFORD].filter((c) => c !== original);
      expect(others).toHaveLength(31);
      for (const c of others) {
        expect(isValidPublicCode(replaceBodyChar(code, i, c)), `pos ${i} -> ${c}`).toBe(false);
      }
    }
  });

  it('troca de vizinhos (índice do corpo 8, string com hífens ajustada) é detectada', () => {
    expect(code[strPos(8)]).not.toBe(code[strPos(9)]);
    expect(isValidPublicCode(swapAdjacent(code, 8))).toBe(false);
  });

  // Transposição de a,b vizinhos no corpo de 11 (posições 0..9 como pares dentro do corpo).
  // O verificador é o do original; o código com b,a deve ser inválido.
  function blindPairs(): string[] {
    const blind: string[] = [];
    for (let i = 0; i < 10; i++) {
      for (const a of CROCKFORD) {
        for (const b of CROCKFORD) {
          if (a === b) continue;
          const body = [...'00000000000'];
          body[i] = a;
          body[i + 1] = b;
          const original = body.join('');
          const swapped = [...body];
          swapped[i] = b;
          swapped[i + 1] = a;
          const code12 = format('TLFS26', original + checkChar(original));
          const forged = format('TLFS26', swapped.join('') + checkChar(original));
          expect(isValidPublicCode(code12)).toBe(true);
          if (isValidPublicCode(forged)) blind.push(`${a}${b}`);
        }
      }
    }
    return [...new Set(blind)].sort();
  }

  it('transposição exaustiva: todos os pares são detectados, exceto 0<->Z', () => {
    expect(blindPairs()).toEqual(['0Z', 'Z0']);
  });

  it('LIMITAÇÃO CONHECIDA (não é bug): 0<->Z NÃO é detectado pelo Luhn mod 32', () => {
    // 0 seguido de Z e Z seguido de 0 somam 31 nas posições (fator 2, 1) -> mesma soma.
    const body = '0Z' + '123456789';
    const swapped = 'Z0' + '123456789';
    const c = checkChar(body);
    expect(checkChar(swapped)).toBe(c);
    expect(isValidPublicCode(format('TLFS26', body + c))).toBe(true);
    expect(isValidPublicCode(format('TLFS26', swapped + c))).toBe(true);
  });

  it('transposição entre o último caractere de dados e o verificador (pos 10<->11), vários corpos', () => {
    const blind: string[] = [];
    for (let k = 0; k < 200; k++) {
      const c = generatePublicCode('TLFS26', (n) => new Uint8Array(n).map((_, i) => (i * 13 + k * 31) & 255));
      const b = bodyOf(c);
      if (b[10] === b[11]) continue;
      if (isValidPublicCode(swapAdjacent(c, 10))) blind.push(c);
    }
    // relatório: só pode acontecer no par 0<->Z
    for (const c of blind) {
      expect(new Set([bodyOf(c)[10], bodyOf(c)[11]])).toEqual(new Set(['0', 'Z']));
    }
  });
});

describe('normalizePublicCode (digitado à mão)', () => {
  const code = generatePublicCode('TLFS26', fixed);

  it('minúsculas, sem hífens, com espaços', () => {
    expect(normalizePublicCode(code.toLowerCase())).toBe(code);
    expect(normalizePublicCode(code.replaceAll('-', ''))).toBe(code);
    expect(normalizePublicCode(`  ${code.replaceAll('-', ' ')}\n`)).toBe(code);
    expect(normalizePublicCode(code)).toBe(code);
  });

  it('O no lugar de 0', () => {
    expect(bodyOf(code)).toContain('0');
    const typed = code.slice(0, 7) + code.slice(7).replace(/0/g, 'O');
    expect(typed).not.toBe(code);
    expect(normalizePublicCode(typed)).toBe(code);
    expect(normalizePublicCode(typed.toLowerCase())).toBe(code);
  });

  it('I e L no lugar de 1', () => {
    let c1: string | null = null;
    for (let k = 0; k < 500 && !c1; k++) {
      const c = generatePublicCode('TLDE26', (n) => new Uint8Array(n).map((_, i) => (i * 5 + k * 17) & 255));
      if (bodyOf(c).includes('1')) c1 = c;
    }
    expect(c1).not.toBeNull();
    const head = c1!.slice(0, 7);
    const tail = c1!.slice(7);
    expect(normalizePublicCode(head + tail.replace(/1/g, 'I'))).toBe(c1);
    expect(normalizePublicCode(head + tail.replace(/1/g, 'L'))).toBe(c1);
    expect(normalizePublicCode((head + tail.replace(/1/g, 'l')).toLowerCase())).toBe(c1);
  });

  it('devolve null para entradas inválidas', () => {
    const body = bodyOf(code);
    const wrongCheck = body.slice(0, 11) + (body[11] === 'A' ? 'B' : 'A');
    const withU = 'U' + body.slice(1);
    const cases: unknown[] = [
      'TLXX26-AAAA-AAAA-AAAA',
      'lixo',
      '',
      code.slice(0, -1),
      code + 'A',
      format('TLFS26', withU),
      format('TLFS26', wrongCheck),
      'A'.repeat(100_000),
      code + ' '.repeat(100),
      null,
      undefined,
      123,
      {},
    ];
    for (const c of cases) expect(normalizePublicCode(c as string), String(c).slice(0, 30)).toBeNull();
  });

  it('rejeita qualquer entrada não-ASCII (toUpperCase de Unicode viraria ASCII)', () => {
    let c1: string | null = null;
    for (let k = 0; k < 500 && !c1; k++) {
      const c = generatePublicCode('TLFS26', (n) => new Uint8Array(n).map((_, i) => (i * 5 + k * 17) & 255));
      if (bodyOf(c).includes('1')) c1 = c;
    }
    expect(c1).not.toBeNull();
    expect(normalizePublicCode(c1!)).toBe(c1); // controle: ASCII passa
    const head = c1!.slice(0, 7);
    const tail = c1!.slice(7);
    const cases: Record<string, string> = {
      'ſ no prefixo': 'TLFſ26' + c1!.slice(6),
      'ı no corpo': head + tail.replace('1', 'ı'),
      'ﬆ': 'TLFﬆ26' + c1!.slice(6),
      'NBSP como separador': c1!.replaceAll('-', '\u00a0'),
      'espaço ideográfico': c1!.replaceAll('-', '\u3000'),
      'zero-width': head + '\u200b' + tail,
      'dígito fullwidth': 'TLFS２6' + c1!.slice(6),
    };
    for (const [name, v] of Object.entries(cases)) expect(normalizePublicCode(v), name).toBeNull();
  });

  it('não mapeia caracteres do prefixo', () => {
    expect(normalizePublicCode('T1FS26' + code.slice(6))).toBeNull();
    expect(normalizePublicCode('TLF526' + code.slice(6))).toBeNull();
    expect(normalizePublicCode('TLFSO6' + code.slice(6))).toBeNull();
    expect(normalizePublicCode('TLFSZ6' + code.slice(6))).toBeNull();
  });
});

describe('isValidPublicCode', () => {
  const code = generatePublicCode('TLAI26', fixed);
  it('devolve false para entradas que não são string (runtime)', () => {
    const inputs: unknown[] = [null, undefined, 123, {}, ''];
    inputs.forEach((v, i) => {
      expect(isValidPublicCode(v as string), `caso ${i}`).toBe(false);
    });
  });
  it('só aceita a forma canônica', () => {
    expect(isValidPublicCode(code)).toBe(true);
    expect(isValidPublicCode(code.toLowerCase())).toBe(false);
    expect(isValidPublicCode(code.replaceAll('-', ''))).toBe(false);
    expect(isValidPublicCode(` ${code}`)).toBe(false);
    expect(isValidPublicCode('')).toBe(false);
  });
});
