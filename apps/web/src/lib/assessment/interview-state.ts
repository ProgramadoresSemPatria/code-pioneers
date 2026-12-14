import type { AssessmentView } from '@cp/shared/dto/assessment';

export const INTERVIEW_QUESTIONS = 5;

export type InterviewPhase = 'preparing' | 'reading' | 'ready' | 'completed' | 'failed';

export type InterviewState = {
  phase: InterviewPhase;
  /** Quantas perguntas da IA já apareceram (1..5; 0 antes da primeira). */
  questionNo: number;
  total: number;
};

/** O que a tela faz com a entrevista, derivado só do que a API devolve. */
export function deriveInterview(view: Pick<AssessmentView, 'status' | 'turns'>): InterviewState {
  const turns = view.turns ?? [];
  const questionNo = Math.min(INTERVIEW_QUESTIONS, turns.filter((t) => t.speaker === 'AI').length);
  const base = { questionNo, total: INTERVIEW_QUESTIONS };
  if (view.status === 'COMPLETED') return { ...base, phase: 'completed' };
  if (view.status === 'FAILED_AI') return { ...base, phase: 'failed' };

  const last = turns[turns.length - 1];
  if (!last) return { ...base, phase: 'preparing' };
  if (view.status === 'AWAITING_AI' || last.speaker === 'CANDIDATE') return { ...base, phase: 'reading' };
  return { ...base, phase: 'ready' };
}

/** A IA está trabalhando: o campo fica travado e a tela continua consultando. */
export function isWaitingForAi(phase: InterviewPhase): boolean {
  return phase === 'preparing' || phase === 'reading';
}
