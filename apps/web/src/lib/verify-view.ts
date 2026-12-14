import { STAGE_MAX, type Stage } from '@cp/shared/score';
import type { CertificatePayload } from '@cp/shared/payload';

export const STAGE_LABEL: Record<Stage, string> = {
  exam: 'Prova',
  practical: 'Desafio prático',
  interview: 'Entrevista com IA',
  tracking: 'Acompanhamento',
};
export const STAGE_ORDER: Stage[] = ['exam', 'practical', 'interview', 'tracking'];
export { STAGE_MAX };

export const TRAIL_LABEL: Record<CertificatePayload['trail'], string> = {
  'full-stack-engineer': 'Full Stack Engineer',
  'ai-engineer': 'AI Engineer',
  'data-engineer': 'Data Engineer',
};
export const LEVEL_LABEL: Record<CertificatePayload['level'], string> = {
  approved: 'Aprovado',
  distinction: 'Aprovado com distinção',
};
export const INTEGRITY_LABEL: Record<CertificatePayload['integrity'], string> = {
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
};

export function formatDatePt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(d);
}

export function formatScore(n: number): string {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(n);
}

/** Só https:// vira link clicável (nunca javascript:, data: nem http). */
export function safeHttpsUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

export function pluralTimes(n: number): string {
  return n === 1 ? 'Verificado 1 vez' : `Verificado ${n} vezes`;
}
