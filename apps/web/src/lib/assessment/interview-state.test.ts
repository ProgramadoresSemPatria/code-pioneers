import { describe, expect, it } from 'vitest';
import type { AssessmentView } from '@cp/shared/dto/assessment';
import { deriveInterview, isWaitingForAi } from './interview-state';

type V = Pick<AssessmentView, 'status' | 'turns'>;
const ai = (n: number) => ({ turnNo: n, speaker: 'AI' as const, text: 'p' });
const me = (n: number) => ({ turnNo: n, speaker: 'CANDIDATE' as const, text: 'r' });

describe('deriveInterview', () => {
  it('sem turnos: a IA está preparando a 1ª pergunta', () => {
    expect(deriveInterview({ status: 'AWAITING_AI', turns: [] })).toEqual({ phase: 'preparing', questionNo: 0, total: 5 });
    expect(deriveInterview({ status: 'PENDING', turns: undefined })).toMatchObject({ phase: 'preparing' });
  });

  it('IN_PROGRESS com o último turno da IA libera o campo', () => {
    const v: V = { status: 'IN_PROGRESS', turns: [ai(1)] };
    expect(deriveInterview(v)).toEqual({ phase: 'ready', questionNo: 1, total: 5 });
  });

  it('AWAITING_AI trava e mantém o contador', () => {
    const v: V = { status: 'AWAITING_AI', turns: [ai(1), me(2)] };
    expect(deriveInterview(v)).toEqual({ phase: 'reading', questionNo: 1, total: 5 });
    expect(isWaitingForAi('reading')).toBe(true);
  });

  it('último turno do candidato trava mesmo com status atrasado', () => {
    expect(deriveInterview({ status: 'IN_PROGRESS', turns: [ai(1), me(2)] }).phase).toBe('reading');
  });

  it('o contador conta turnos da IA e nunca passa de 5', () => {
    const turns = [ai(1), me(2), ai(3), me(4), ai(5), me(6), ai(7), me(8), ai(9), me(10), ai(11)];
    expect(deriveInterview({ status: 'IN_PROGRESS', turns }).questionNo).toBe(5);
  });

  it('COMPLETED e FAILED_AI', () => {
    expect(deriveInterview({ status: 'COMPLETED', turns: [ai(1), me(2)] }).phase).toBe('completed');
    expect(deriveInterview({ status: 'FAILED_AI', turns: [ai(1), me(2)] }).phase).toBe('failed');
    expect(isWaitingForAi('ready')).toBe(false);
    expect(isWaitingForAi('completed')).toBe(false);
  });
});
