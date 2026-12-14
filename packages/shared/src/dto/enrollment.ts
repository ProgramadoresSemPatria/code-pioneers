import { z } from 'zod';
import { trailSlugSchema } from '../public-code.ts';
import { httpsUrl } from '../safe-schemas.ts';
import { ASSESSMENT_STATUSES, CHECK_STATUSES, ENROLLMENT_STATUSES } from '../transitions.ts';

export const createEnrollmentSchema = z.strictObject({ trailSlug: trailSlugSchema });
export type CreateEnrollmentInput = z.infer<typeof createEnrollmentSchema>;

export const enrollmentCreatedSchema = z.strictObject({
  id: z.string(),
  status: z.enum(ENROLLMENT_STATUSES),
});
export type EnrollmentCreated = z.infer<typeof enrollmentCreatedSchema>;

export const trailSummarySchema = z.strictObject({
  slug: trailSlugSchema,
  name: z.string(),
  description: z.string(),
});
export type TrailSummary = z.infer<typeof trailSummarySchema>;

export const challengeDtoSchema = z.strictObject({
  desafio: z.string(),
  rubrica: z.string(),
  amostras: z.array(z.strictObject({ name: z.string(), url: z.string() })),
});
export type ChallengeDto = z.infer<typeof challengeDtoSchema>;

export const comprehensionViewSchema = z.strictObject({
  status: z.enum(CHECK_STATUSES),
  aiLevel: z.number().int().min(1).max(5).nullable(),
  aiFeedback: z.string().nullable(),
});
export type ComprehensionView = z.infer<typeof comprehensionViewSchema>;

/**
 * Query de `GET /lessons/:id`. `z.object` (não strict): chaves desconhecidas são ignoradas, nunca 400.
 * O campo `video` da resposta só vem quando o cliente pede `?include=video`, para manter a
 * compatibilidade entre versões do web e da API implantados separadamente (ADR 0030).
 */
export const lessonViewQuerySchema = z.object({ include: z.enum(['video']).optional() });
export type LessonViewQuery = z.infer<typeof lessonViewQuerySchema>;

/** Aula completa para o player (`GET /lessons/:id`, ADR 0017). Sem gabarito nem resumo para a IA. */
export const lessonViewSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  type: z.enum(['VIDEO', 'TEXT']),
  durationSec: z.number().int().min(0),
  contentUrl: httpsUrl.nullable(),
  markdown: z.string(),
  explainPrompt: z.string(),
  module: z.strictObject({ id: z.string(), title: z.string() }),
  progress: z.strictObject({
    watchedSeconds: z.number().int().min(0),
    completed: z.boolean(),
  }),
  comprehension: comprehensionViewSchema.extend({ checkId: z.string() }).nullable(),
  video: z
    .strictObject({
      youtubeId: z.string().regex(/^[\w-]{11}$/),
      title: z.string(),
      channel: z.string(),
      durationSec: z.number().int().positive(),
      guide: z.string(),
    })
    .nullable()
    // Opcional: ausente quando o cliente não pediu `?include=video` (ADR 0030).
    .optional(),
});
export type LessonView = z.infer<typeof lessonViewSchema>;

const assessmentSummarySchema = z
  .strictObject({
    id: z.string(),
    status: z.enum(ASSESSMENT_STATUSES),
    score: z.number().nullable(),
  })
  .nullable();

export const enrollmentOverviewSchema = z.strictObject({
  enrollment: z
    .strictObject({
      id: z.string(),
      status: z.enum(ENROLLMENT_STATUSES),
      trail: z.strictObject({ slug: trailSlugSchema, name: z.string() }),
    })
    .nullable(),
  modules: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      position: z.number().int(),
      unlocked: z.boolean(),
      lessons: z.array(
        z.strictObject({
          id: z.string(),
          title: z.string(),
          type: z.enum(['VIDEO', 'TEXT']),
          durationSec: z.number().int(),
          completed: z.boolean(),
          comprehension: comprehensionViewSchema.nullable(),
        }),
      ),
    }),
  ),
  assessments: z.strictObject({
    exam: assessmentSummarySchema,
    practical: assessmentSummarySchema,
    interview: assessmentSummarySchema,
  }),
  canStartExam: z.boolean(),
});
export type EnrollmentOverview = z.infer<typeof enrollmentOverviewSchema>;

export const lessonProgressSchema = z
  .strictObject({
    watchedSeconds: z.number().int().min(0).max(86_400).optional(),
    completed: z.literal(true).optional(),
  })
  .refine((v) => v.watchedSeconds !== undefined || v.completed !== undefined, {
    message: 'informe watchedSeconds ou completed',
  });
export type LessonProgressInput = z.infer<typeof lessonProgressSchema>;

export const lessonProgressResultSchema = z.strictObject({ completed: z.boolean() });

export const comprehensionSubmitSchema = z.strictObject({
  // Sem NUL: o Postgres recusa \u0000 em texto (viraria 500).
  responseText: z
    .string()
    .min(30)
    .max(3000)
    .refine((v) => !v.includes('\u0000'), { message: 'caractere inválido' }),
});
export type ComprehensionSubmitInput = z.infer<typeof comprehensionSubmitSchema>;

export const comprehensionAcceptedSchema = z.strictObject({ checkId: z.string() });
