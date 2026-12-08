import { z } from 'zod';

// Só os tipos (T1B). A geração, a normalização e o verificador entram na T4 (A).
export const trailSlugSchema = z.enum(['full-stack-engineer', 'ai-engineer', 'data-engineer']);
export type TrailSlug = z.infer<typeof trailSlugSchema>;
