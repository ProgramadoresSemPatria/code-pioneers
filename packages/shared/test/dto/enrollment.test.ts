import { describe, expect, it } from 'vitest';
import {
  challengeDtoSchema,
  comprehensionSubmitSchema,
  comprehensionViewSchema,
  createEnrollmentSchema,
  enrollmentCreatedSchema,
  enrollmentOverviewSchema,
  lessonProgressSchema,
  lessonViewQuerySchema,
  lessonViewSchema,
  trailSummarySchema,
} from '../../src/dto/enrollment.ts';

describe('dto/enrollment', () => {
  it('createEnrollmentSchema: só trilhas conhecidas', () => {
    expect(createEnrollmentSchema.safeParse({ trailSlug: 'ai-engineer' }).success).toBe(true);
    expect(createEnrollmentSchema.safeParse({ trailSlug: 'x' }).success).toBe(false);
    expect(createEnrollmentSchema.safeParse({ trailSlug: 'ai-engineer', userId: '1' }).success).toBe(
      false,
    );
  });

  it('trailSummary e challenge', () => {
    expect(
      trailSummarySchema.safeParse({ slug: 'ai-engineer', name: 'AI', description: 'd' }).success,
    ).toBe(true);
    expect(
      challengeDtoSchema.safeParse({
        desafio: '# x',
        rubrica: '# r',
        amostras: [{ name: 'a.csv', url: '/a.csv' }],
      }).success,
    ).toBe(true);
    expect(challengeDtoSchema.safeParse({ desafio: '# x', rubrica: '# r' }).success).toBe(false);
  });

  const overview = {
    enrollment: { id: 'e1', status: 'IN_PROGRESS', trail: { slug: 'ai-engineer', name: 'AI' } },
    modules: [
      {
        id: 'm1',
        title: 'Fundamentos',
        position: 1,
        unlocked: true,
        lessons: [
          {
            id: 'l1',
            title: 'Aula',
            type: 'TEXT',
            durationSec: 600,
            completed: false,
            comprehension: { status: 'DONE', aiLevel: 4, aiFeedback: 'ok' },
          },
          {
            id: 'l2',
            title: 'Aula 2',
            type: 'VIDEO',
            durationSec: 300,
            completed: false,
            comprehension: null,
          },
        ],
      },
    ],
    assessments: { exam: null, practical: null, interview: { id: 'a1', status: 'PENDING', score: null } },
    canStartExam: false,
  };

  it('enrollmentOverviewSchema: válido, sem matrícula e extras', () => {
    expect(enrollmentOverviewSchema.safeParse(overview).success).toBe(true);
    expect(
      enrollmentOverviewSchema.safeParse({ ...overview, enrollment: null, modules: [] }).success,
    ).toBe(true);
    expect(enrollmentOverviewSchema.safeParse({ ...overview, extra: 1 }).success).toBe(false);
    expect(
      enrollmentOverviewSchema.safeParse({
        ...overview,
        enrollment: { ...overview.enrollment, status: 'XYZ' },
      }).success,
    ).toBe(false);
  });

  it('lessonProgressSchema', () => {
    expect(lessonProgressSchema.safeParse({ watchedSeconds: 10 }).success).toBe(true);
    expect(lessonProgressSchema.safeParse({ completed: true }).success).toBe(true);
    expect(lessonProgressSchema.safeParse({ watchedSeconds: -1 }).success).toBe(false);
    expect(lessonProgressSchema.safeParse({ completed: false }).success).toBe(false);
    expect(lessonProgressSchema.safeParse({}).success).toBe(false);
  });

  it('comprehensionSubmitSchema: 30..3000', () => {
    expect(comprehensionSubmitSchema.safeParse({ responseText: 'x'.repeat(30) }).success).toBe(true);
    expect(comprehensionSubmitSchema.safeParse({ responseText: 'x'.repeat(29) }).success).toBe(false);
    expect(comprehensionSubmitSchema.safeParse({ responseText: 'x'.repeat(3001) }).success).toBe(
      false,
    );
  });

  it('comprehensionViewSchema', () => {
    expect(
      comprehensionViewSchema.safeParse({ status: 'PENDING', aiLevel: null, aiFeedback: null })
        .success,
    ).toBe(true);
    expect(
      comprehensionViewSchema.safeParse({ status: 'DONE', aiLevel: 6, aiFeedback: 'x' }).success,
    ).toBe(false);
  });

  it('enrollmentCreatedSchema: { id, status }', () => {
    expect(enrollmentCreatedSchema.safeParse({ id: 'e1', status: 'IN_PROGRESS' }).success).toBe(true);
    expect(enrollmentCreatedSchema.safeParse({ id: 'e1', status: 'X' }).success).toBe(false);
    expect(enrollmentCreatedSchema.safeParse({ id: 'e1', status: 'IN_PROGRESS', userId: 'u' }).success).toBe(false);
  });
});

describe('lessonViewSchema', () => {
  const base = {
    id: 'l1',
    title: 'Aula 1',
    type: 'TEXT',
    durationSec: 300,
    contentUrl: null,
    markdown: '# Aula',
    explainPrompt: 'Explique com suas palavras o que aprendeu.',
    module: { id: 'm1', title: 'Módulo 1' },
    progress: { watchedSeconds: 0, completed: false },
    comprehension: null,
    video: null,
  };

  it('aceita aula TEXT sem vídeo e sem checagem', () => {
    expect(lessonViewSchema.safeParse(base).success).toBe(true);
  });

  it('aceita a resposta SEM a chave video (API sem opt-in) e com video: null', () => {
    const semVideo: Record<string, unknown> = { ...base };
    delete semVideo.video;
    expect('video' in semVideo).toBe(false);
    expect(lessonViewSchema.safeParse(semVideo).success).toBe(true);
    expect(lessonViewSchema.safeParse({ ...semVideo, video: null }).success).toBe(true);
  });

  it('lessonViewQuerySchema: {} e include=video passam; outro valor reprova; chave desconhecida é ignorada', () => {
    expect(lessonViewQuerySchema.safeParse({}).success).toBe(true);
    expect(lessonViewQuerySchema.safeParse({ include: 'video' }).success).toBe(true);
    expect(lessonViewQuerySchema.safeParse({ include: 'outra' }).success).toBe(false);
    expect(lessonViewQuerySchema.parse({ foo: 'bar' })).toEqual({});
  });

  it('aceita VIDEO com checagem pendente', () => {
    const v = {
      ...base,
      type: 'VIDEO',
      contentUrl: 'https://www.youtube.com/watch?v=abc',
      comprehension: { checkId: 'c1', status: 'PENDING', aiLevel: null, aiFeedback: null },
    };
    expect(lessonViewSchema.safeParse(v).success).toBe(true);
  });

  it('aceita video preenchido e recusa youtubeId com 12 caracteres', () => {
    const video = { youtubeId: 'dQw4w9WgXcQ', title: 'T', channel: 'C', durationSec: 60, guide: '## Sobre o vídeo' };
    expect(lessonViewSchema.safeParse({ ...base, video }).success).toBe(true);
    expect(lessonViewSchema.safeParse({ ...base, video: { ...video, youtubeId: 'dQw4w9WgXcQx' } }).success).toBe(
      false,
    );
  });

  it('recusa chave extra', () => {
    expect(lessonViewSchema.safeParse({ ...base, gabarito: 'x' }).success).toBe(false);
  });

  it('recusa contentUrl não https', () => {
    expect(
      lessonViewSchema.safeParse({ ...base, type: 'VIDEO', contentUrl: 'http://youtube.com/watch?v=abc' })
        .success,
    ).toBe(false);
  });

  it('recusa aiLevel fora de 1..5', () => {
    const v = {
      ...base,
      comprehension: { checkId: 'c1', status: 'DONE', aiLevel: 6, aiFeedback: 'ok' },
    };
    expect(lessonViewSchema.safeParse(v).success).toBe(false);
  });
});

describe('comprehensionSubmitSchema', () => {
  const ok = 'Explico com as minhas palavras o que aprendi sobre o tema.';
  it('recusa caractere nulo (o Postgres não aceita em texto)', () => {
    expect(comprehensionSubmitSchema.safeParse({ responseText: ok }).success).toBe(true);
    expect(comprehensionSubmitSchema.safeParse({ responseText: `${ok}\u0000` }).success).toBe(false);
  });
});
