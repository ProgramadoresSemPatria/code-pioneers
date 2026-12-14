'use client';

import { useEffect, useState } from 'react';
import { certKeysSchema, type VerifyResponse } from '@cp/shared/dto/verify';
import { keyVerdict, verifyInBrowser } from '@/lib/verify-signature';
import { formatDatePt } from '@/lib/verify-view';

type State = 'checking' | 'valid' | 'retired' | 'invalid' | 'unsupported' | 'keys-error';

/** Confere a assinatura no navegador com a chave de /.well-known/cert-keys.json. */
export function SignatureCheck({
  payload,
  signature,
}: Pick<VerifyResponse, 'payload' | 'signature'>) {
  // O keyId do payload é assinado; o do envelope da resposta não é e não decide nada.
  const keyId = payload.keyId;
  const [state, setState] = useState<State>('checking');
  const [retiredAt, setRetiredAt] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let result: State = 'invalid';
      let retired: string | null = null;
      try {
        const res = await fetch('/.well-known/cert-keys.json', { cache: 'no-store' });
        const keys = res.ok ? certKeysSchema.safeParse(await res.json()) : null;
        if (!keys?.success) {
          result = 'keys-error';
        } else {
          const key = keys.data.keys.find((k) => k.keyId === keyId);
          if (key) {
            const ok = await verifyInBrowser(payload, signature, key.publicKey);
            if (ok === 'unsupported') result = 'unsupported';
            else if (!ok) result = 'invalid';
            else {
              const verdict = keyVerdict(key, payload.issuedAt);
              if (verdict.kind === 'active') result = 'valid';
              else if (verdict.kind === 'retired') {
                result = 'retired';
                retired = verdict.retiredAt;
              } else result = 'invalid'; // emitido depois da aposentadoria da chave
            }
          }
        }
      } catch {
        result = 'keys-error';
      }
      if (alive) {
        setRetiredAt(retired);
        setState(result);
      }
    })();
    return () => {
      alive = false;
    };
  }, [payload, signature, keyId]);

  if (state === 'checking') {
    return (
      <p role="status" className="text-sm text-muted">
        Verificando…
      </p>
    );
  }
  if (state === 'valid') {
    return (
      <p role="status" className="text-sm font-semibold text-ok">
        Assinatura verificada no seu navegador ✓
      </p>
    );
  }
  if (state === 'keys-error') {
    return (
      <p role="status" className="text-sm text-muted">
        Não foi possível buscar a chave pública para conferir. Tente de novo em instantes.
      </p>
    );
  }
  if (state === 'retired') {
    return (
      <p role="status" className="text-sm font-semibold text-text">
        Assinatura confere, mas foi feita com uma chave aposentada
        {retiredAt && formatDatePt(retiredAt) ? ` em ${formatDatePt(retiredAt)}` : ''}.
        {retiredAt ? ' O certificado foi emitido antes disso, então continua válido.' : ''}
      </p>
    );
  }
  if (state === 'unsupported') {
    return (
      <p role="status" className="text-sm text-muted">
        Seu navegador não confere assinaturas Ed25519, então a assinatura não foi conferida aqui.
        Atualize o navegador ou use outro para conferir.
      </p>
    );
  }
  return (
    <p
      role="alert"
      className="border-l-2 border-danger bg-danger/[.06] px-3.5 py-2.5 text-sm font-bold text-danger"
    >
      Assinatura inválida: este certificado não pode ser confiado.
    </p>
  );
}
