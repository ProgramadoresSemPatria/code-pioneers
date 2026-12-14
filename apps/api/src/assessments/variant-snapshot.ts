import { z } from 'zod';

/**
 * Retrato imutável da variante da prova, gravado em `Assessment.variantSnapshot` no início (#28).
 * Guarda o gabarito (`answer`): este tipo é interno da API e NUNCA entra em DTO de resposta nem em log.
 * `optionOrder[exibido] = índice original`; `options` e `answer` seguem a ordem original.
 */
export const variantSnapshotSchema = z.object({
  questions: z
    .array(
      z.object({
        questionId: z.string().min(1),
        statement: z.string().min(1),
        options: z.array(z.string()).length(4),
        optionOrder: z.array(z.number().int().min(0).max(3)).length(4),
        answer: z.number().int().min(0).max(3),
      }),
    )
    .min(1),
});

export type VariantSnapshot = z.infer<typeof variantSnapshotSchema>;
