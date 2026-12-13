import type { EnrollmentOverview } from '@cp/shared/dto/enrollment';

export type AssessmentStep =
  | { heading: string; label: string; href: string }
  | { heading: string; label: string; disabledReason: string };

/** Próxima etapa da avaliação, derivada só do painel (prova, prático, entrevista, resultado). */
export function nextAssessmentStep(o: Pick<EnrollmentOverview, 'assessments' | 'canStartExam'>): AssessmentStep {
  const { exam, practical, interview } = o.assessments;
  if (!exam) {
    return o.canStartExam
      ? { heading: 'Prova final', label: 'Iniciar prova', href: '/avaliacao/prova' }
      : {
          heading: 'Prova final',
          label: 'Iniciar prova',
          disabledReason: 'Conclua todas as aulas para liberar a prova.',
        };
  }
  if (exam.status !== 'COMPLETED') {
    return { heading: 'Prova final', label: 'Continuar a prova', href: '/avaliacao/prova' };
  }
  if (!practical) {
    return { heading: 'Desafio prático', label: 'Ir para o desafio prático', href: '/avaliacao/pratico' };
  }
  if (practical.status !== 'COMPLETED') {
    return { heading: 'Desafio prático', label: 'Continuar o desafio prático', href: '/avaliacao/pratico' };
  }
  if (!interview) {
    return { heading: 'Entrevista', label: 'Ir para a entrevista', href: '/avaliacao/entrevista' };
  }
  if (interview.status !== 'COMPLETED') {
    return { heading: 'Entrevista', label: 'Continuar a entrevista', href: '/avaliacao/entrevista' };
  }
  return { heading: 'Resultado', label: 'Ver resultado', href: '/resultado' };
}
