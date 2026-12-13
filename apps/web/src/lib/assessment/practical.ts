import { parseGithubUrl } from '@cp/shared/repo';
import type { PracticalRubric } from '@cp/shared/score';

export const REPO_URL_MAX = 300;

/** Mensagem de erro para a URL, ou null se for um repositório do GitHub bem formado. */
export function validateRepoUrl(raw: string): string | null {
  const url = raw.trim();
  if (url === '') return 'Informe a URL do repositório.';
  if (url.length > REPO_URL_MAX) return 'A URL é longa demais.';
  if (!parseGithubUrl(url)) {
    return 'Use a URL de um repositório do GitHub, como https://github.com/usuario/repositorio.';
  }
  return null;
}

export const RUBRIC_LABELS: Record<keyof PracticalRubric, string> = {
  architecture: 'Arquitetura',
  security: 'Segurança',
  codeQuality: 'Qualidade do código',
  tests: 'Testes',
  readme: 'README',
};

export type PracticalSubmitProblem =
  | { kind: 'message'; text: string }
  | { kind: 'resume' }
  | { kind: 'exam-pending' };

/** Traduz a falha do POST /assessments/practical (e do retry). */
export function practicalProblem(status: number, code: string): PracticalSubmitProblem {
  if (code === 'PRACTICAL_ALREADY_SUBMITTED') return { kind: 'resume' };
  if (code === 'EXAM_PENDING') return { kind: 'exam-pending' };
  if (status === 422) return { kind: 'message', text: 'Repositório não encontrado ou privado' };
  if (status === 429 && code === 'DAILY_LIMIT') {
    return { kind: 'message', text: 'Você chegou ao limite de envios do desafio de hoje. Tente de novo amanhã.' };
  }
  if (status === 429) return { kind: 'message', text: 'Muitos envios seguidos. Aguarde um minuto e tente de novo.' };
  if (status === 502) {
    return { kind: 'message', text: 'Não conseguimos consultar o GitHub agora. Tente de novo em instantes.' };
  }
  if (status === 503) {
    return { kind: 'message', text: 'Não foi possível iniciar a correção agora. Tente de novo em instantes.' };
  }
  if (code === 'NOT_RETRYABLE') {
    return { kind: 'message', text: 'Este envio não pode ser repetido. Recarregue a página.' };
  }
  return { kind: 'message', text: 'Não foi possível enviar. Tente de novo.' };
}

/** Acertos a partir da nota da prova (0..maxScore) quando só o painel devolve a nota. */
export function correctFromScore(score: number, maxScore: number, total = 10): number {
  if (!(maxScore > 0)) return 0;
  return Math.max(0, Math.min(total, Math.round((score / maxScore) * total)));
}

const SAMPLE_PATH = /^\/trails\/[a-z0-9-]+\/challenge\/amostras\/[^/?#\\]+$/;

/** href seguro de uma amostra: só o caminho exato da API (nome já codificado), pelo proxy do web. */
export function sampleHref(url: string): string | null {
  if (!SAMPLE_PATH.test(url) || /%(?:2e|2f|5c)/i.test(url)) return null;
  const name = url.slice(url.lastIndexOf('/') + 1);
  if (name === '.' || name === '..') return null;
  return `/api${url}`;
}
