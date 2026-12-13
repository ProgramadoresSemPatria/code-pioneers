import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { examStartResponseSchema, examSubmitResultSchema } from '@cp/shared/dto/assessment';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../prisma/seed/index';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { ContentService, type LoadedTrail } from '../src/content/content.service';
import {
  completeAllLessons,
  createEnrollment,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

// Regressão: `pnpm db:seed` com uma prova aberta nunca apaga questão (FK Restrict de AssessmentAnswer);
// só rebaixa para reviewed=false. A prova continua íntegra pelo retrato (variantSnapshot).

type Diff = 'EASY' | 'MEDIUM' | 'HARD';
const DIFFS: Diff[] = [
  ...Array.from({ length: 8 }, () => 'EASY' as const),
  ...Array.from({ length: 8 }, () => 'MEDIUM' as const),
  ...Array.from({ length: 4 }, () => 'HARD' as const),
];
const QUESTIONS = DIFFS.map((difficulty, i) => ({
  key: `q-${String(i + 1).padStart(2, '0')}`,
  moduleKey: 'fundamentos',
  difficulty,
  statement: `Questão ${i + 1} (${difficulty}) sobre engenharia de software?`,
  options: [`A-${i + 1}`, `B-${i + 1}`, `C-${i + 1}`, `D-${i + 1}`],
  answer: i % 4,
  source: 'HUMAN' as const,
  reviewed: true,
}));

const contentWith = (questions: typeof QUESTIONS): ContentService =>
  ({
    listTrailSlugs: () => ['full-stack-engineer'] as const,
    loadTrail: () =>
      ({
        manifest: {
          slug: 'full-stack-engineer',
          name: 'Full Stack',
          description: 'Teste',
          modules: [
            {
              key: 'fundamentos',
              title: 'Fundamentos',
              position: 1,
              lessons: ['a', 'b'].map((key) => ({
                key,
                title: `Aula ${key}`,
                type: 'TEXT',
                durationSec: 600,
                file: `aulas/${key}.md`,
              })),
            },
          ],
        },
        lessons: { a: '# A\n', b: '# B\n' },
        questions: { questions },
      }) as unknown as LoadedTrail,
  }) as unknown as ContentService;

describe('seed preserva questão de prova aberta com retrato (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();

  beforeAll(async () => {
    process.env.VARIANT_SECRET ??= 'segredo-variante-teste-0123456789';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });
  beforeEach(resetDb);
  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  async function openExam() {
    await runSeed({ prisma, content: contentWith(QUESTIONS), adminPassword: '' });
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const token = await app
      .get(JwtService)
      .signAsync({ sub: enrollment.userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    const cookie = `cp_session=${token}`;
    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    return { cookie, res, started: examStartResponseSchema.parse(res.body) };
  }

  it('questão sorteada some do questoes.json: continua no banco (reviewed=false), a retomada é igual e o submit corrige pelo retrato', async () => {
    const { cookie, res, started } = await openExam();
    const drawnIds = started.questions.map((q) => q.questionId);
    const drawn = await prisma.question.findMany({ where: { id: { in: drawnIds } } });
    const drawnKeys = new Set(drawn.map((q) => q.key.replace('full-stack-engineer:', '')));
    // gabarito original, lido antes do seed
    const answers = started.questions.map((q) => {
      const row = drawn.find((d) => d.id === q.questionId)!;
      return { questionId: q.questionId, optionIndex: q.options.indexOf((row.options as string[])[row.answer]!), timeSpentMs: 900 };
    });

    // o seed roda com o questoes.json SEM nenhuma das sorteadas
    await runSeed({ prisma, content: contentWith(QUESTIONS.filter((q) => !drawnKeys.has(q.key))), adminPassword: '' });

    const after = await prisma.question.findMany({ where: { id: { in: drawnIds } } });
    expect(after).toHaveLength(10);
    expect(after.every((q) => q.reviewed === false)).toBe(true);

    const again = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    expect(again.body).toEqual(res.body);

    const submit = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(200);
    expect(examSubmitResultSchema.parse(submit.body)).toEqual({ score: 20, correct: 10, total: 10 });
    expect(await prisma.assessmentAnswer.count({ where: { assessmentId: started.assessmentId } })).toBe(10);

    // um seed depois da correção (respostas apontam para as questões, FK Restrict) também não quebra nem apaga
    await runSeed({ prisma, content: contentWith(QUESTIONS.filter((q) => !drawnKeys.has(q.key))), adminPassword: '' });
    expect(await prisma.question.count({ where: { id: { in: drawnIds } } })).toBe(10);
  });
});
