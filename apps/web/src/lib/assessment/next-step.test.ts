import { describe, expect, it } from 'vitest';
import type { EnrollmentOverview } from '@cp/shared/dto/enrollment';
import { nextAssessmentStep } from './next-step';

type Summary = EnrollmentOverview['assessments']['exam'];
const S = (status: NonNullable<Summary>['status']): Summary => ({ id: 'x', status, score: null });

function ov(
  a: { exam?: Summary; practical?: Summary; interview?: Summary },
  canStartExam = true,
): Pick<EnrollmentOverview, 'assessments' | 'canStartExam'> {
  return {
    canStartExam,
    assessments: { exam: a.exam ?? null, practical: a.practical ?? null, interview: a.interview ?? null },
  };
}

describe('nextAssessmentStep', () => {
  it('sem prova e liberado: Iniciar prova', () => {
    expect(nextAssessmentStep(ov({}))).toEqual({ heading: 'Prova final', label: 'Iniciar prova', href: '/avaliacao/prova' });
  });
  it('sem prova e bloqueado: botão desabilitado com o motivo', () => {
    expect(nextAssessmentStep(ov({}, false))).toEqual({
      heading: 'Prova final',
      label: 'Iniciar prova',
      disabledReason: 'Conclua todas as aulas para liberar a prova.',
    });
  });
  it('prova não concluída: Continuar a prova', () => {
    for (const s of ['IN_PROGRESS', 'AWAITING_AI', 'FAILED_AI'] as const) {
      expect(nextAssessmentStep(ov({ exam: S(s) }, false))).toEqual({
        heading: 'Prova final',
        label: 'Continuar a prova',
        href: '/avaliacao/prova',
      });
    }
  });
  it('prova concluída sem prático: Ir para o desafio prático', () => {
    expect(nextAssessmentStep(ov({ exam: S('COMPLETED') }))).toEqual({
      heading: 'Desafio prático',
      label: 'Ir para o desafio prático',
      href: '/avaliacao/pratico',
    });
  });
  it('prático não concluído: Continuar o desafio prático', () => {
    expect(nextAssessmentStep(ov({ exam: S('COMPLETED'), practical: S('FAILED_AI') }))).toEqual({
      heading: 'Desafio prático',
      label: 'Continuar o desafio prático',
      href: '/avaliacao/pratico',
    });
  });
  it('prático concluído sem entrevista: Ir para a entrevista', () => {
    expect(nextAssessmentStep(ov({ exam: S('COMPLETED'), practical: S('COMPLETED') }))).toEqual({
      heading: 'Entrevista',
      label: 'Ir para a entrevista',
      href: '/avaliacao/entrevista',
    });
  });
  it('entrevista não concluída: Continuar a entrevista', () => {
    expect(
      nextAssessmentStep(ov({ exam: S('COMPLETED'), practical: S('COMPLETED'), interview: S('AWAITING_AI') })),
    ).toEqual({ heading: 'Entrevista', label: 'Continuar a entrevista', href: '/avaliacao/entrevista' });
  });
  it('entrevista concluída: Ver resultado', () => {
    expect(
      nextAssessmentStep(ov({ exam: S('COMPLETED'), practical: S('COMPLETED'), interview: S('COMPLETED') })),
    ).toEqual({ heading: 'Resultado', label: 'Ver resultado', href: '/resultado' });
  });
});
