import { isValidPublicCode } from '@cp/shared/public-code';
import { tryParseUrl } from '@cp/shared/safe-schemas';
import { STAGE_MAX, STAGE_MIN, stageSchema, type CertLevel, type ScoreBreakdown, type Stage } from '@cp/shared/score';

export const STAGE_LABEL: Record<Stage, string> = {
  exam: 'Prova',
  practical: 'Desafio prático',
  interview: 'Entrevista',
  tracking: 'Acompanhamento',
};

export type StageRow = {
  stage: Stage;
  label: string;
  score: number;
  max: number;
  min: number;
  /** Posição da marca do mínimo na barra, em %. */
  minPercent: number;
  belowMin: boolean;
};

export function stageRows(b: ScoreBreakdown, only?: readonly Stage[]): StageRow[] {
  return stageSchema.options
    .filter((s) => !only || only.includes(s))
    .map((s) => ({
      stage: s,
      label: STAGE_LABEL[s],
      score: b[s],
      max: STAGE_MAX[s],
      min: STAGE_MIN[s],
      minPercent: (STAGE_MIN[s] / STAGE_MAX[s]) * 100,
      belowMin: b[s] < STAGE_MIN[s],
    }));
}

export function formatScore(n: number): string {
  return String(Math.round(n * 10) / 10).replace('.', ',');
}

export function levelLabel(level: CertLevel | null): string {
  if (level === 'distinction') return 'Aprovado com distinção';
  if (level === 'approved') return 'Aprovado';
  return '';
}

export function resultErrorMessage(code: string): string {
  switch (code) {
    case 'NETWORK':
      return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.';
    case 'NO_RESULT':
      return 'Ainda não há resultado para mostrar.';
    case 'NOT_FOUND':
      return 'Não encontramos essa matrícula.';
    case 'INVALID_TRANSITION':
      return 'Sua avaliação ainda não está pronta para o resultado. Conclua as etapas e volte aqui.';
    case 'ASSESSMENTS_PENDING':
      return 'Alguma etapa ainda não terminou. Conclua a prova, o desafio e a entrevista para ver o resultado.';
    case 'TOO_MANY_REQUESTS':
      return 'Muitas tentativas. Aguarde um minuto e tente de novo.';
    case 'INVALID_RESPONSE':
      return 'Recebemos uma resposta inesperada do servidor. Tente de novo em instantes.';
    default:
      return 'Não foi possível concluir agora. Tente de novo.';
  }
}

const RELEASE_PATH = '/certificado/liberar';
const RELEASE_HASH = /^#[A-Za-z0-9_-]{43}$/;

/**
 * Só aceita o link de liberação da própria origem do app: caminho exato, sem query e com o token (43 caracteres
 * base64url) no fragmento (ADR 0027). Devolve o caminho relativo com o fragmento, ou null (o token nunca deve sair
 * para outro host).
 */
export function releaseHref(url: string, origin: string): string | null {
  if (url.includes('?')) return null;
  const u = tryParseUrl(url);
  if (!u || u.origin !== origin || u.username || u.password) return null;
  if (u.pathname !== RELEASE_PATH || !RELEASE_HASH.test(u.hash)) return null;
  return u.pathname + u.hash;
}

/** Links do certificado só para um código no formato público (com dígito verificador); senão null. */
export function certificateLinks(code: string): { code: string; verifyHref: string; pdfHref: string } | null {
  if (!isValidPublicCode(code)) return null;
  const c = encodeURIComponent(code);
  return { code, verifyHref: `/verify/${c}`, pdfHref: `/api/certificates/${c}/pdf` };
}
