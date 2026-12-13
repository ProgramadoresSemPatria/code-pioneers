'use client';

import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import { AssessmentShell, Loading, LoadProblem, NoEnrollment } from '@/components/assessment/AssessmentShell';
import { PracticalFlow } from '@/components/assessment/PracticalFlow';
import { useApiResource } from '@/lib/useApiResource';

export function PraticoView() {
  const { data, error } = useApiResource('/enrollments/me', enrollmentOverviewSchema);
  return (
    <AssessmentShell current="pratico" eyebrow="Etapa 2 de 3" title="Desafio prático">
      {error ? <LoadProblem error={error} /> : !data ? <Loading /> : null}
      {data && !data.enrollment ? <NoEnrollment /> : null}
      {data?.enrollment ? (
        <PracticalFlow
          slug={data.enrollment.trail.slug}
          summary={data.assessments.practical}
          examDone={data.assessments.exam?.status === 'COMPLETED'}
        />
      ) : null}
    </AssessmentShell>
  );
}
