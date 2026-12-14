import { z } from 'zod';

// Só os sinais que vêm do cliente. `similarity` e `inconsistency` são do servidor.
// A severidade é sempre calculada no servidor: o campo `severity` nem é aceito.
export const clientIntegrityTypeSchema = z.enum(['paste', 'tab_blur', 'fast_typing']);
export type ClientIntegrityType = z.infer<typeof clientIntegrityTypeSchema>;

const counter = z.number().int().min(0).max(86_400_000);

export const integrityEventsSchema = z.strictObject({
  events: z
    .array(
      z.strictObject({
        type: clientIntegrityTypeSchema,
        assessmentId: z.string().min(1).max(64).optional(),
        payload: z.strictObject({
          length: counter.optional(),
          durationMs: counter.optional(),
          chars: counter.optional(),
          ms: counter.optional(),
        }),
        occurredAt: z.iso.datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(50),
});
export type IntegrityEventsInput = z.infer<typeof integrityEventsSchema>;

export const integrityAcceptedSchema = z.strictObject({
  accepted: z.number().int().min(0).max(50),
});
