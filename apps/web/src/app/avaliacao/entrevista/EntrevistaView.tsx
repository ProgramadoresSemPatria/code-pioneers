'use client';

import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import { AssessmentShell, Loading, LoadProblem, NoEnrollment } from '@/components/assessment/AssessmentShell';
import { InterviewChat } from '@/components/assessment/InterviewChat';
import { useApiResource } from '@/lib/useApiResource';

export function EntrevistaView() {
  const { data, error } = useApiResource('/enrollments/me', enrollmentOverviewSchema);
  return (
    <AssessmentShell current="entrevista" eyebrow="Etapa 3 de 3" title="Entrevista">
      {error ? <LoadProblem error={error} /> : !data ? <Loading /> : null}
      {data && !data.enrollment ? <NoEnrollment /> : null}
      {data?.enrollment ? (
        <InterviewChat
          summary={data.assessments.interview}
          practicalDone={data.assessments.practical?.status === 'COMPLETED'}
        />
      ) : null}
    </AssessmentShell>
  );
}
