import { describe, expect, it } from 'vitest';
import { practicalReviewSchema } from '@cp/shared/ai-schemas/practical';
import { registerSchema } from '@cp/shared/dto/auth';

describe('@cp/shared por subpath', () => {
  it('a api importa DTOs e schemas de IA sem barril', () => {
    expect(registerSchema.safeParse({ name: 'Ana', email: 'a@b.co', password: '12345678' }).success).toBe(
      true,
    );
    expect(practicalReviewSchema.safeParse({}).success).toBe(false);
  });
});
