import { describe, expect, it } from 'vitest';
import { parseGithubUrl, selectFiles } from '../src/repo.ts';

describe('parseGithubUrl', () => {
  it.each([
    ['https://github.com/a/b.git', { owner: 'a', repo: 'b' }],
    ['https://github.com/a/b', { owner: 'a', repo: 'b' }],
    ['https://github.com/a/b/', { owner: 'a', repo: 'b' }],
    ['https://github.com/a/b.git/', { owner: 'a', repo: 'b' }],
    ['https://github.com/Foo-Bar/my.repo_1-x', { owner: 'Foo-Bar', repo: 'my.repo_1-x' }],
    ['https://github.com/a/b.git.git', { owner: 'a', repo: 'b.git' }],
    [`https://github.com/${'a'.repeat(39)}/${'r'.repeat(100)}`, { owner: 'a'.repeat(39), repo: 'r'.repeat(100) }],
  ])('aceita %s', (url, expected) => {
    expect(parseGithubUrl(url)).toEqual(expected);
  });

  it.each([
    'https://gitlab.com/a/b',
    'https://github.com.evil.com/a/b',
    'https://www.github.com/a/b',
    'https://evil.com/https://github.com/a/b',
    'http://github.com/a/b',
    'https://github.com/a/b/tree/main',
    'https://github.com/a/b/blob/main/x.ts',
    'https://github.com/a',
    'https://github.com/a/',
    'https://github.com//b',
    'https://github.com/a/b?x=1',
    'https://github.com/a/b#frag',
    'https://user@github.com/a/b',
    'https://user:pw@github.com/a/b',
    'https://github.com:443/a/b',
    'javascript:alert(1)',
    'ssh://git@github.com/a/b',
    ' https://github.com/a/b',
    'https://github.com/a/b\n',
    `https://github.com/${'a'.repeat(40)}/b`,
    `https://github.com/a/${'r'.repeat(101)}`,
    'https://github.com/a_b/c',
    'https://github.com/a/b c',
    'https://github.com/a/..',
    'https://github.com/a/.',
    'https://github.com/a/.git',
    '',
  ])('recusa %j', (url) => {
    expect(parseGithubUrl(url)).toBeNull();
  });

  it('recusa valor que não é string', () => {
    for (const v of [null, undefined, 42, {}, ['https://github.com/a/b']] as unknown[]) {
      expect(parseGithubUrl(v as string)).toBeNull();
    }
  });
});

const f = (path: string, size = 100) => ({ path, size });

describe('selectFiles', () => {
  it('ignora lockfiles, diretórios gerados em qualquer nível e binários', () => {
    const tree = [
      f('src/a.ts'),
      f('package-lock.json'),
      f('pnpm-lock.yaml'),
      f('yarn.lock'),
      f('apps/web/yarn.lock'),
      f('node_modules/x/index.js'),
      f('apps/api/node_modules/y/index.js'),
      f('dist/main.js'),
      f('packages/z/build/out.js'),
      f('.next/cache/a.js'),
      f('coverage/lcov.info'),
      f('.git/config'),
      f('docs/logo.PNG'),
      f('fonts/a.woff2'),
      f('release.zip'),
      f('spec.pdf'),
    ];
    expect(selectFiles(tree)).toEqual(['src/a.ts']);
  });

  it('não confunde nomes parecidos com diretórios excluídos', () => {
    const tree = [f('src/distribution/a.ts', 30), f('mybuild/b.ts', 20), f('src/node_modules.ts', 10)];
    expect(selectFiles(tree)).toEqual(['src/node_modules.ts', 'mybuild/b.ts', 'src/distribution/a.ts']);
  });

  it('exclui arquivo maior que 40 KB e aceita exatamente 40 KB', () => {
    expect(selectFiles([f('big.ts', 40_001), f('ok.ts', 40_000)])).toEqual(['ok.ts']);
  });

  it('exclui tamanho inválido e caminho inseguro', () => {
    expect(
      selectFiles([f('a.ts', -1), f('b.ts', Number.NaN), f('../c.ts'), f('/d.ts'), f('e/../f.ts'), f('ok.ts')]),
    ).toEqual(['ok.ts']);
  });

  it('ordena: README, manifestos, depois os demais por tamanho crescente', () => {
    const tree = [
      f('src/big.ts', 900),
      f('src/small.ts', 10),
      f('prisma/schema.prisma', 500),
      f('docker-compose.yml', 50),
      f('tsconfig.json', 40),
      f('package.json', 30),
      f('Readme.md', 20),
      f('src/mid.ts', 300),
    ];
    expect(selectFiles(tree)).toEqual([
      'Readme.md',
      'package.json',
      'tsconfig.json',
      'docker-compose.yml',
      'prisma/schema.prisma',
      'src/small.ts',
      'src/mid.ts',
      'src/big.ts',
    ]);
  });

  it('respeita maxBytes e mantém a prioridade quando falta espaço', () => {
    const tree = [f('src/a.ts', 60), f('README.md', 50), f('package.json', 30), f('src/b.ts', 20)];
    const out = selectFiles(tree, 100);
    expect(out).toEqual(['README.md', 'package.json', 'src/b.ts']);
    expect(out.reduce((s, p) => s + tree.find((t) => t.path === p)!.size, 0)).toBeLessThanOrEqual(100);
  });

  it('usa 80 000 bytes por padrão', () => {
    const tree = Array.from({ length: 5 }, (_, i) => f(`src/f${i}.ts`, 30_000));
    expect(selectFiles(tree)).toHaveLength(2);
  });

  it('é determinístico e não depende da ordem de entrada', () => {
    const tree = [f('b.ts', 10), f('a.ts', 10), f('c.ts', 5), f('README.md', 1)];
    const out = selectFiles(tree);
    expect(out).toEqual(['README.md', 'c.ts', 'a.ts', 'b.ts']);
    expect(selectFiles([...tree].reverse())).toEqual(out);
  });

  it('não repete caminho duplicado', () => {
    expect(selectFiles([f('a.ts'), f('a.ts')])).toEqual(['a.ts']);
  });
});
