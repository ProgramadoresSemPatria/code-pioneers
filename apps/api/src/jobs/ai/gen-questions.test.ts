import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { questionFileSchema } from '@cp/shared/content';
import { afterEach, describe, expect, it } from 'vitest';
import { generateQuestionsForTrail } from '../../../scripts/gen-questions';
import { ContentService } from '../../content/content.service';
import { AiService } from './ai.service';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setupTempTrail(withReviewedQuestions = false): string {
  const root = mkdtempSync(join(tmpdir(), 'cp-gen-questions-'));
  dirs.push(root);
  const trailDir = join(root, 'full-stack-engineer');
  mkdirSync(join(trailDir, 'aulas'), { recursive: true });

  writeFileSync(
    join(trailDir, 'trail.json'),
    JSON.stringify(
      {
        slug: 'full-stack-engineer',
        name: 'Full Stack Engineer',
        description: 'Trilha de teste para geração de questões.',
        modules: [
          {
            key: 'fundamentos',
            title: 'Fundamentos',
            position: 1,
            lessons: [
              { key: 'fund-1', title: 'HTTP e REST', type: 'TEXT', durationSec: 600, file: 'aulas/fund-1.md' },
              { key: 'fund-2', title: 'Auth', type: 'TEXT', durationSec: 600, file: 'aulas/fund-2.md' },
              { key: 'fund-3', title: 'SQL', type: 'TEXT', durationSec: 600, file: 'aulas/fund-3.md' },
            ],
          },
          {
            key: 'nivel-1',
            title: 'Nível 1',
            position: 2,
            unlockMinScore: 3,
            lessons: [
              { key: 'n1-1', title: 'OWASP', type: 'TEXT', durationSec: 600, file: 'aulas/n1-1.md' },
              { key: 'n1-2', title: 'Testes', type: 'TEXT', durationSec: 600, file: 'aulas/n1-2.md' },
              { key: 'n1-3', title: 'Escala', type: 'TEXT', durationSec: 600, file: 'aulas/n1-3.md' },
            ],
          },
        ],
      },
      null,
      2,
    ),
  );

  writeFileSync(
    join(trailDir, 'desafio.md'),
    '## Contexto\nx\n## O que construir\nx\n## Requisitos\nx\n## Como entregar\nx\n## Como será avaliado\nx\n',
  );

  writeFileSync(
    join(trailDir, 'aulas', 'fund-1.md'),
    '## Objetivo\nAprender HTTP.\n## Explicação\nVerbos REST.\n## Exemplo\nGET /items\n## Armadilhas comuns\nGET mutando estado.\n## Explique com suas palavras\nExplique idempotência.\n## Resumo para a IA\nHTTP e verbos idempotentes.\n',
  );

  if (withReviewedQuestions) {
    writeFileSync(
      join(trailDir, 'questoes.json'),
      JSON.stringify(
        {
          questions: [
            {
              key: 'q-01',
              moduleKey: 'fundamentos',
              difficulty: 'EASY',
              statement: 'Questão já revisada por humano que não pode ser sobrescrita.',
              options: ['A', 'B', 'C', 'D'],
              answer: 0,
              source: 'HUMAN',
              reviewed: true,
            },
          ],
        },
        null,
        2,
      ),
    );
  }

  return root;
}

describe('gen-questions', () => {
  it('gera 20 questões válidas (8 EASY, 8 MEDIUM, 4 HARD; 10 por módulo) com source AI e reviewed false', async () => {
    const root = setupTempTrail();
    const mockAi = new AiService({ mode: 'mock', model: 'mock' });

    const result = await generateQuestionsForTrail({
      trail: 'full-stack-engineer',
      contentRoot: root,
      ai: mockAi,
    });

    expect(result.questions).toHaveLength(20);
    expect(new Set(result.questions.map((q) => q.key)).size).toBe(20);
    expect(result.questions.every((q) => q.source === 'AI' && q.reviewed === false)).toBe(true);

    const byDifficulty = (d: string) => result.questions.filter((q) => q.difficulty === d).length;
    expect(byDifficulty('EASY')).toBe(8);
    expect(byDifficulty('MEDIUM')).toBe(8);
    expect(byDifficulty('HARD')).toBe(4);

    const byModule = (m: string) => result.questions.filter((q) => q.moduleKey === m).length;
    expect(byModule('fundamentos')).toBe(10);
    expect(byModule('nivel-1')).toBe(10);

    const saved = JSON.parse(
      readFileSync(join(root, 'full-stack-engineer', 'questoes.json'), 'utf8'),
    ) as unknown;
    expect(questionFileSchema.safeParse(saved).success).toBe(true);

    const [check] = new ContentService(root).checkContent({
      requireComplete: false,
      trail: 'full-stack-engineer',
    });
    expect(check!.problems).toEqual([]);
  });

  it('recusa sobrescrever questoes.json que já tem questões com reviewed: true sem --force', async () => {
    const root = setupTempTrail(true);
    const mockAi = new AiService({ mode: 'mock', model: 'mock' });

    await expect(
      generateQuestionsForTrail({
        trail: 'full-stack-engineer',
        contentRoot: root,
        ai: mockAi,
      }),
    ).rejects.toThrow(/reviewed: true/);

    const forced = await generateQuestionsForTrail({
      trail: 'full-stack-engineer',
      contentRoot: root,
      ai: mockAi,
      force: true,
    });
    expect(forced.questions).toHaveLength(20);
    expect(forced.questions.every((q) => q.reviewed === false)).toBe(true);
  });

  it('recusa slug de trilha inválido', async () => {
    const root = setupTempTrail();
    const mockAi = new AiService({ mode: 'mock', model: 'mock' });

    await expect(
      generateQuestionsForTrail({
        trail: '../fora',
        contentRoot: root,
        ai: mockAi,
      }),
    ).rejects.toThrow(/trilha inválida/i);
  });
});
