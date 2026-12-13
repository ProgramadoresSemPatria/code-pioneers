import type { AssessmentView } from '@cp/shared/dto/assessment';
import type { PracticalRubric } from '@cp/shared/score';
import { RUBRIC_LABELS } from '@/lib/assessment/practical';

const ORDER = ['architecture', 'security', 'codeQuality', 'tests', 'readme'] as const satisfies readonly (keyof PracticalRubric)[];

/** Resultado do desafio: nota, rubrica (0–5 por critério), comentários e habilidades. */
export function PracticalReview({ view }: { view: AssessmentView }) {
  const review = view.review;
  return (
    <section aria-labelledby="resultado-pratico" className="mt-10 max-w-[68ch] border-t border-line-strong pt-6">
      <h2 id="resultado-pratico" className="sr-only">
        Resultado do desafio
      </h2>
      <p className="font-display text-[clamp(26px,4.5vw,36px)] font-bold leading-tight tracking-[-0.01em]">
        {view.score !== null ? `${view.score} de ${view.maxScore} pontos` : 'Desafio avaliado'}
      </p>

      {review ? (
        <>
          <h3 className="mt-8 text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Rubrica</h3>
          <dl className="mt-3 border-t border-line">
            {ORDER.map((key) => {
              const value = review.rubric[key];
              return (
                <div key={key} className="flex min-h-[52px] items-center justify-between gap-4 border-b border-line py-2.5">
                  <dt className="text-[15px]">{RUBRIC_LABELS[key]}</dt>
                  <dd className="flex items-center gap-3">
                    <span aria-hidden="true" className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} className={['h-1.5 w-5 rounded-full', n <= value ? 'bg-accent' : 'bg-line-strong'].join(' ')} />
                      ))}
                    </span>
                    <span className="min-w-[4.5ch] text-right text-[14px] tabular-nums text-muted">{value} de 5</span>
                  </dd>
                </div>
              );
            })}
          </dl>

          {review.comments.length > 0 ? (
            <>
              <h3 className="mt-8 text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Comentários da IA</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-muted">
                {review.comments.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          ) : null}

          <h3 className="mt-8 text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Habilidades demonstradas</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {review.skills.map((s, i) => (
              <li key={i} className="rounded-full border border-line-strong px-3 py-1 text-[14px]">
                {s}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
