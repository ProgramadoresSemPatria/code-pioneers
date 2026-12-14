'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  assessmentViewSchema,
  examStartResponseSchema,
  type ExamStartResponse,
  type ExamSubmitResult,
} from '@cp/shared/dto/assessment';
import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import { AssessmentShell, LinkButton, Loading, LoadProblem, NoEnrollment } from '@/components/assessment/AssessmentShell';
import { ExamRunner } from '@/components/assessment/ExamRunner';
import { useAuthRedirect } from '@/components/assessment/useAuthRedirect';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { correctFromScore } from '@/lib/assessment/practical';
import { useApiResource } from '@/lib/useApiResource';

const CAPTURE_NOTICE =
  'Para proteger o seu certificado, registramos quando você cola texto, digita muito rápido ou sai da aba. Desses sinais guardamos só números (tamanho e tempo), nunca o conteúdo.';

function startProblem(err: unknown): string {
  if (err instanceof ApiErrorWeb) {
    if (err.code === 'LESSONS_INCOMPLETE') return 'Conclua todas as aulas antes de iniciar a prova.';
    if (err.code === 'ALREADY_SUBMITTED') return 'A prova já foi enviada. Recarregue a página para ver a nota.';
    if (err.status === 404) return 'Não encontramos uma matrícula ativa.';
  }
  return 'Não foi possível abrir a prova. Tente de novo.';
}

function ExamResult({ correct, total, detail }: { correct: number; total: number; detail?: string }) {
  return (
    <Reveal i={2} className="mt-10 max-w-[60ch]">
      <p role="status" className="font-display text-[clamp(28px,5vw,40px)] font-bold leading-tight tracking-[-0.01em]">
        Você acertou {correct} de {total}
      </p>
      {detail ? <p className="mt-2 text-[15px] text-muted">{detail}</p> : null}
      <p className="mt-4 text-[15px] leading-relaxed text-muted">
        A prova está concluída. A próxima etapa é o desafio prático: um repositório seu, avaliado pela IA.
      </p>
      <LinkButton href="/avaliacao/pratico" primary>
        Ir para o desafio prático
      </LinkButton>
    </Reveal>
  );
}

/** Prova já enviada: busca a nota e não reinicia nada. */
function ExamDone({ id }: { id: string }) {
  const { data, error } = useApiResource(`/assessments/${encodeURIComponent(id)}`, assessmentViewSchema);
  if (error) return <LoadProblem error={error} />;
  if (!data) return <Loading />;
  const score = data.score ?? 0;
  return (
    <ExamResult
      correct={correctFromScore(score, data.maxScore)}
      total={10}
      detail={`Nota da prova: ${score} de ${data.maxScore} pontos.`}
    />
  );
}

export function ProvaView() {
  const { data, error } = useApiResource('/enrollments/me', enrollmentOverviewSchema);
  const toLogin = useAuthRedirect();
  const [exam, setExam] = useState<ExamStartResponse | null>(null);
  const [result, setResult] = useState<ExamSubmitResult | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  async function start() {
    if (busy.current) return;
    busy.current = true;
    setStarting(true);
    setProblem(null);
    try {
      // Idempotente: com a prova aberta, devolve a mesma variante.
      setExam(await api('/assessments/exam/start', { method: 'POST', schema: examStartResponseSchema }));
    } catch (err) {
      if (toLogin(err)) return;
      setProblem(startProblem(err));
    }
    busy.current = false;
    setStarting(false);
  }

  const summary = data?.assessments.exam ?? null;
  const running = exam !== null && result === null;

  return (
    <AssessmentShell current="prova" eyebrow="Etapa 1 de 3" title="Prova">
      {error ? <LoadProblem error={error} /> : !data ? <Loading /> : null}

      {data && !data.enrollment ? <NoEnrollment /> : null}

      {data?.enrollment && result ? (
        <ExamResult correct={result.correct} total={result.total} />
      ) : null}

      {data?.enrollment && !result && summary?.status === 'COMPLETED' ? <ExamDone id={summary.id} /> : null}

      {data?.enrollment && !result && summary?.status !== 'COMPLETED' && !running ? (
        <Reveal i={2} className="mt-8 max-w-[60ch]">
          <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-muted">
            <li>10 questões de múltipla escolha, uma por vez.</li>
            <li>Você pode voltar e mudar uma resposta até enviar.</li>
            <li>Depois do envio, a prova não pode ser refeita.</li>
          </ul>
          <p className="mt-5 text-[13px] leading-relaxed text-muted">{CAPTURE_NOTICE}</p>

          {problem ? (
            <div className="mt-5 max-w-[480px]">
              <Alert tone="danger">{problem}</Alert>
            </div>
          ) : null}

          {summary || data.canStartExam ? (
            <div className="mt-6">
              <Button onClick={() => void start()} loading={starting}>
                {summary ? 'Continuar a prova' : 'Começar a prova'}
              </Button>
            </div>
          ) : (
            <p className="mt-6 text-[15px] text-muted">
              Conclua todas as aulas para liberar a prova. <Link href="/painel" className="font-medium text-accent underline underline-offset-2">Voltar ao painel</Link>
            </p>
          )}
        </Reveal>
      ) : null}

      {data?.enrollment && running ? <ExamRunner exam={exam} onSubmitted={setResult} /> : null}
    </AssessmentShell>
  );
}
