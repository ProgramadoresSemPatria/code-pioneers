import { formatScore, type StageRow } from '@/lib/result';

/** Barras por etapa. A marca do mínimo é um traço; o texto repete nota e mínimo (não depende de cor). */
export function StageBars({ rows, label }: { rows: StageRow[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-6">
      {rows.map((r) => {
        const text = `${formatScore(r.score)} de ${r.max}`;
        return (
          <li key={r.stage}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span id={`stage-${r.stage}`} className="text-[15px] font-medium">
                {r.label}
              </span>
              <span className="text-[14px] text-muted">
                <span className="font-semibold text-text">{text}</span>
                {' · '}mínimo {formatScore(r.min)}
                {r.belowMin ? <span className="font-semibold text-danger"> · abaixo do mínimo</span> : null}
              </span>
            </div>
            <div
              role="meter"
              aria-labelledby={`stage-${r.stage}`}
              aria-valuemin={0}
              aria-valuemax={r.max}
              aria-valuenow={r.score}
              aria-valuetext={`${text}, mínimo ${formatScore(r.min)}`}
              className="relative mt-2.5 h-2 rounded-full bg-line"
            >
              <div
                className={`h-full origin-left rounded-full transition-transform duration-300 motion-reduce:transition-none ${
                  r.belowMin ? 'bg-danger' : 'bg-accent'
                }`}
                style={{ transform: `scaleX(${r.score / r.max})` }}
              />
              <span
                aria-hidden="true"
                data-testid={`min-${r.stage}`}
                className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-text"
                style={{ left: `${r.minPercent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
