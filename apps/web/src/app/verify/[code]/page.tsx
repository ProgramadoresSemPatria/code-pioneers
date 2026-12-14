import type { Metadata } from 'next';
import { verifyResponseSchema } from '@cp/shared/dto/verify';
import { canonicalize } from '@cp/shared/canonical-json';
import { normalizePublicCode } from '@cp/shared/public-code';
import { Brand } from '@/components/ui/Brand';
import { buttonClass } from '@/components/ui/Button';
import { CodeLookup } from '@/components/verify/CodeLookup';
import { evidenceMatches } from '@/lib/verify-signature';
import { SignatureCheck } from '@/components/verify/SignatureCheck';
import { serverApi } from '@/lib/server-api';
import {
  formatDatePt,
  formatScore,
  INTEGRITY_LABEL,
  LEVEL_LABEL,
  pluralTimes,
  safeHttpsUrl,
  STAGE_LABEL,
  STAGE_MAX,
  STAGE_ORDER,
  TRAIL_LABEL,
} from '@/lib/verify-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verificação de certificado · Code Pioneers',
  robots: { index: false, follow: false },
};

const METHODS = new Set(['qr', 'link', 'code']);

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col px-6 pb-20 pt-8 sm:pt-12">
      <header>
        <Brand />
      </header>
      {children}
    </main>
  );
}

function NotFound() {
  return (
    <Shell>
      <h1 className="mt-12 font-display text-[clamp(30px,5.5vw,42px)] font-bold leading-[1.05] tracking-[-0.02em]">
        Certificado não encontrado
      </h1>
      <p className="mt-4 text-[15px] leading-relaxed text-muted">
        Não achamos nenhum certificado com esse código. Confira se digitou tudo, com os hífens, e tente de novo.
      </p>
      <CodeLookup />
    </Shell>
  );
}

function Unavailable() {
  return (
    <Shell>
      <h1 className="mt-12 font-display text-[clamp(30px,5.5vw,42px)] font-bold leading-[1.05] tracking-[-0.02em]">
        Verificação indisponível
      </h1>
      <p role="alert" className="mt-4 text-[15px] leading-relaxed text-muted">
        Não conseguimos consultar o certificado agora. Isso não quer dizer que ele seja inválido: tente de novo em instantes.
      </p>
    </Shell>
  );
}

export default async function VerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ m?: string | string[] }>;
}) {
  const { code: rawCode } = await params;
  const { m: rawM } = await searchParams;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawCode);
  } catch {
    return <NotFound />;
  }
  const code = normalizePublicCode(decoded);
  if (!code) return <NotFound />;
  const m = typeof rawM === 'string' && METHODS.has(rawM) ? rawM : undefined;

  const res = await serverApi(
    `/verify/${encodeURIComponent(code)}${m ? `?m=${m}` : ''}`,
    verifyResponseSchema,
  );
  if (!res.ok) {
    return res.status === 400 || res.status === 404 ? <NotFound /> : <Unavailable />;
  }

  const v = res.data;
  const p = v.payload;
  const revoked = v.status === 'REVOKED';
  // O que é assinado precisa bater com o que foi pedido: outro código ou outro keyId = não confiável.
  const consistent = p.code === code && p.keyId === v.keyId;
  const signedOk = v.signatureValid && consistent;
  // Hash das evidências dentro do payload assinado (ADR 0028): evidência adulterada = não confiável.
  const evidenceOk = (await evidenceMatches(v.evidence, p)) === true;
  const trusted = signedOk && evidenceOk;
  const repoUrl = safeHttpsUrl(v.evidence.repoUrl);
  const commit = v.evidence.commitSha;
  const commitUrl =
    repoUrl && /^[0-9a-f]{7,64}$/i.test(commit)
      ? `${repoUrl.replace(/\/+$/, '')}/commit/${commit}`
      : null;

  return (
    <Shell>
      <div className="mt-12 flex flex-wrap items-center gap-3">
        <span
          data-testid="seal"
          className={[
            'inline-flex min-h-9 items-center gap-2 rounded-full border px-4 text-sm font-bold',
            revoked || !trusted
              ? 'border-danger text-danger bg-danger/[.08]'
              : 'border-ok text-ok bg-ok/[.08]',
          ].join(' ')}
        >
          <span aria-hidden="true">{revoked || !trusted ? '✕' : '✓'}</span>
          {!trusted ? 'Não confiável' : revoked ? 'Revogado' : 'Válido'}
        </span>
        <span className="text-sm text-muted">{p.code}</span>
      </div>

      {revoked ? (
        <p className="mt-4 border-l-2 border-danger bg-danger/[.06] px-3.5 py-2.5 text-sm leading-relaxed">
          <strong>Motivo da revogação:</strong> {v.revokedReason ?? 'Não informado.'}
        </p>
      ) : null}

      <h1 className="mt-6 font-display text-[clamp(32px,6vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]">
        {p.holder}
      </h1>
      <p className="mt-3 text-[17px] text-muted">
        {LEVEL_LABEL[p.level]} em <strong className="text-text">{TRAIL_LABEL[p.trail]}</strong>
      </p>

      {!signedOk ? (
        <p
          role="alert"
          className="mt-6 border-l-2 border-danger bg-danger/[.06] px-3.5 py-2.5 text-sm font-bold text-danger"
        >
          Assinatura inválida: os dados deste certificado não conferem. Não confie nele.
        </p>
      ) : !evidenceOk ? (
        <p
          role="alert"
          className="mt-6 border-l-2 border-danger bg-danger/[.06] px-3.5 py-2.5 text-sm font-bold text-danger"
        >
          Evidências divergentes: as evidências mostradas não são as que foram assinadas. Não confie neste
          certificado.
        </p>
      ) : null}

      <section aria-labelledby="notas" className="mt-10 border-t border-line pt-8">
        <h2 id="notas" className="font-display text-2xl font-semibold tracking-[-0.01em]">
          Nota
        </h2>
        <p className="mt-2 text-[15px]">
          <span className="font-display text-4xl font-bold">{formatScore(p.score.total)}</span>
          <span className="text-muted"> / 100</span>
        </p>
        <dl className="mt-5 grid gap-3 text-[15px] sm:grid-cols-2">
          {STAGE_ORDER.map((s) => (
            <div key={s} className="border-b border-line pb-3">
              <dt className="text-[13px] font-semibold text-muted">{STAGE_LABEL[s]}</dt>
              <dd className="mt-1 font-medium">
                {formatScore(p.score[s])} <span className="text-muted">/ {STAGE_MAX[s]}</span>
              </dd>
            </div>
          ))}
          <div className="border-b border-line pb-3">
            <dt className="text-[13px] font-semibold text-muted">Integridade</dt>
            <dd className="mt-1 font-medium">{INTEGRITY_LABEL[p.integrity]}</dd>
          </div>
          <div className="border-b border-line pb-3">
            <dt className="text-[13px] font-semibold text-muted">Emitido em</dt>
            <dd className="mt-1 font-medium">{formatDatePt(p.issuedAt)}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="evidencias" className="mt-10 border-t border-line pt-8">
        <h2 id="evidencias" className="font-display text-2xl font-semibold tracking-[-0.01em]">
          Evidências
        </h2>
        {!signedOk ? (
          <p role="alert" className="mt-2 text-sm font-bold text-danger">
            Assinatura inválida: não é possível conferir as evidências.
          </p>
        ) : evidenceOk ? (
          <p role="status" className="mt-2 text-sm font-semibold text-ok">
            Evidências conferidas ✓
            <span className="block font-normal text-muted">
              O hash destas informações está dentro dos dados assinados e confere.
            </span>
          </p>
        ) : (
          <p role="alert" className="mt-2 text-sm font-bold text-danger">
            Evidências divergentes: o hash não confere com o dos dados assinados. Ignore o conteúdo abaixo.
          </p>
        )}
        <dl className="mt-5 grid gap-5 text-[15px]">
          <div>
            <dt className="text-[13px] font-semibold text-muted">Repositório do desafio</dt>
            <dd className="mt-1 break-all font-medium">
              {repoUrl ? (
                <a
                  href={repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent underline-offset-2 hover:underline"
                >
                  {repoUrl.replace(/^https:\/\//, '')}
                </a>
              ) : (
                <span>{v.evidence.repoUrl}</span>
              )}
              <span className="block text-muted">
                commit{' '}
                {commitUrl ? (
                  <a
                    href={commitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent underline-offset-2 hover:underline"
                  >
                    {commit.slice(0, 12)}
                  </a>
                ) : (
                  commit.slice(0, 12)
                )}
              </span>
            </dd>
          </div>
          {v.evidence.skills.length > 0 ? (
            <div>
              <dt className="text-[13px] font-semibold text-muted">Habilidades identificadas</dt>
              <dd className="mt-2">
                <ul className="flex flex-wrap gap-2">
                  {v.evidence.skills.map((s) => (
                    <li key={s} className="rounded-full border border-line-strong px-3 py-1 text-sm">
                      {s}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ) : null}
          {v.evidence.interviewExcerpts.length > 0 ? (
            <div>
              <dt className="text-[13px] font-semibold text-muted">Trechos da entrevista</dt>
              <dd className="mt-2 grid gap-4">
                {v.evidence.interviewExcerpts.map((e, i) => (
                  <figure key={i} className="border-l-2 border-line-strong pl-4">
                    <figcaption className="text-sm text-muted">{e.question}</figcaption>
                    <blockquote className="mt-1 whitespace-pre-wrap leading-relaxed">{e.answer}</blockquote>
                  </figure>
                ))}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section aria-labelledby="assinatura" className="mt-10 border-t border-line pt-8">
        <h2 id="assinatura" className="font-display text-2xl font-semibold tracking-[-0.01em]">
          Assinatura
        </h2>
        <div className="mt-4 min-h-6">
          {consistent ? <SignatureCheck payload={p} signature={v.signature} evidence={v.evidence} /> : null}
        </div>
        <details className="mt-5 text-sm">
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">Ver dados assinados</summary>
          <p className="mt-2 text-muted">JSON canônico (chaves ordenadas, sem espaços):</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-3 text-xs">
            {canonicalize(p)}
          </pre>
          <p className="mt-3 text-muted">Assinatura Ed25519 (base64url), chave {v.keyId}:</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-3 text-xs">
            {v.signature}
          </pre>
        </details>
      </section>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-8">
        <p className="text-sm text-muted">{pluralTimes(v.verificationsCount)}</p>
        <a
          href={`/api/certificates/${encodeURIComponent(code)}/pdf`}
          className={buttonClass('ghost', '!min-h-11 !px-5 !py-2 !text-sm')}
        >
          Baixar PDF
        </a>
      </footer>
    </Shell>
  );
}
