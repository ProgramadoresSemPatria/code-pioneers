// Contrato da liberação (ADR 0010). A implementação é da T17 (A); a finalização (C) já chama daqui.
import type { ReleaseViewDto } from '@cp/shared/dto/result';

/** Só existe em memória, na resposta ao aluno: nunca é gravado no banco. Tipo vem do schema do shared. */
export type ReleaseView = ReleaseViewDto;

/**
 * Cria (ou substitui) a liberação da matrícula. `tx` é provisório (`unknown`):
 * a T7 troca por `Prisma.TransactionClient`.
 */
export function createRelease(tx: unknown, enrollmentId: string): Promise<ReleaseView> {
  void tx;
  void enrollmentId;
  return Promise.reject(new Error('createRelease: não implementado (T17)'));
}
