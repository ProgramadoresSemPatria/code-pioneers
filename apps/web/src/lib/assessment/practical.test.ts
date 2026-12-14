import { describe, expect, it } from 'vitest';
import { correctFromScore, practicalProblem, sampleHref, validateRepoUrl } from './practical';

describe('validateRepoUrl', () => {
  it('aceita github.com/{dono}/{repo} (com .git e barra)', () => {
    expect(validateRepoUrl('https://github.com/ada/calc')).toBeNull();
    expect(validateRepoUrl('  https://github.com/ada/calc.git/ ')).toBeNull();
  });
  it('recusa vazio, outros hosts, http e caminhos extras', () => {
    expect(validateRepoUrl('')).toBe('Informe a URL do repositório.');
    for (const u of [
      'https://gitlab.com/ada/calc',
      'http://github.com/ada/calc',
      'https://github.com/ada',
      'https://github.com/ada/calc/tree/main',
      'javascript:alert(1)',
    ]) {
      expect(validateRepoUrl(u), u).toMatch(/GitHub/);
    }
  });
  it('recusa URL longa demais', () => {
    expect(validateRepoUrl('https://github.com/a/' + 'b'.repeat(300))).toBe('A URL é longa demais.');
  });
});

describe('practicalProblem', () => {
  it('422 vira a mensagem do repositório', () => {
    expect(practicalProblem(422, 'REPO_INVALID')).toEqual({
      kind: 'message',
      text: 'Repositório não encontrado ou privado',
    });
  });
  it('409 mapeia para retomar ou voltar à prova', () => {
    expect(practicalProblem(409, 'PRACTICAL_ALREADY_SUBMITTED')).toEqual({ kind: 'resume' });
    expect(practicalProblem(409, 'EXAM_PENDING')).toEqual({ kind: 'exam-pending' });
  });
  it('429, 502 e 503 têm mensagens próprias e distintas', () => {
    const texts = [
      practicalProblem(429, 'DAILY_LIMIT'),
      practicalProblem(429, 'THROTTLED'),
      practicalProblem(502, 'GITHUB_UNAVAILABLE'),
      practicalProblem(503, 'QUEUE_UNAVAILABLE'),
      practicalProblem(500, 'X'),
    ].map((p) => (p.kind === 'message' ? p.text : ''));
    expect(new Set(texts).size).toBe(5);
    expect(texts[0]).toMatch(/limite/);
  });
});

describe('correctFromScore', () => {
  it('converte nota em acertos', () => {
    expect(correctFromScore(14, 20)).toBe(7);
    expect(correctFromScore(0, 20)).toBe(0);
    expect(correctFromScore(20, 20)).toBe(10);
    expect(correctFromScore(5, 0)).toBe(0);
  });
});

describe('sampleHref', () => {
  it('passa pelo proxy /api e recusa destinos estranhos', () => {
    expect(sampleHref('/trails/full-stack-engineer/challenge/amostras/contrato.json')).toBe(
      '/api/trails/full-stack-engineer/challenge/amostras/contrato.json',
    );
    expect(sampleHref('https://evil.example/x')).toBeNull();
    expect(sampleHref('//evil.example/x')).toBeNull();
    expect(sampleHref('/trails/../admin')).toBeNull();
  });
  it('aceita só /trails/<slug>/challenge/amostras/<nome>, com nomes codificados', () => {
    const base = '/trails/ai-engineer/challenge/amostras/';
    expect(sampleHref(base + '01-ferias-e-folgas.md')).toBe('/api' + base + '01-ferias-e-folgas.md');
    expect(sampleHref(base + 'meu%20arquivo.csv')).toBe('/api' + base + 'meu%20arquivo.csv');
    for (const bad of [
      '/trails/x/challenge',
      '/trails/x/challenge/amostras/',
      '/trails/x/challenge/amostras/a/b',
      '/trails/x/challenge/amostras/a?q=1',
      '/trails/x/challenge/amostras/a#h',
      '/trails/x/challenge/amostras/a\\b',
      '/trails/x/challenge/amostras/..',
      '/trails/X/challenge/amostras/a',
      '/trails/x/challenge/amostras/%2e%2e',
      '/trails/x/challenge/amostras/%2E%2E',
      '/trails/x/challenge/amostras/a%2Fb',
      '/trails/x/challenge/amostras/a%5cb',
      '/trails/x%2fy/challenge/amostras/a',
    ]) {
      expect(sampleHref(bad), bad).toBeNull();
    }
  });
});
