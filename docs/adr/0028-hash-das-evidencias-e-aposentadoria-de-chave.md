# 0028 — Hash das evidências no payload e aposentadoria de chave

- **Status:** aceita · 2026-12-13

## Contexto
A ADR 0006 assina o payload do certificado com Ed25519, mas as evidências que o `/verify` mostra (repositório, commit, habilidades e trechos da entrevista) ficam fora do payload. Hoje a página avisa "evidências fora da assinatura": quem alterasse o banco poderia mudar o que é exibido sem invalidar a assinatura. Além disso, `SigningKey.active = false` não diz **quando** a chave parou de assinar, então não dá para aceitar os certificados emitidos antes da aposentadoria e recusar os emitidos depois (follow-ups da #44).

Ainda não há certificado em produção, então nada precisa de compatibilidade com payloads sem o campo novo.

## Decisão
**1. `evidenceHash` no payload assinado.**
- `evidenceHash = sha256_hex(canonicalize(evidence))`, com `evidence = { repoUrl, commitSha, skills, interviewExcerpts }` (o mesmo objeto de `verifyResponseSchema.evidence`, agora `evidenceSchema` em `@cp/shared/evidence`).
- Campo **obrigatório** em `certificatePayloadSchema` (`/^[0-9a-f]{64}$/`). Sem versão antiga para aceitar.
- Uma só montagem (`apps/api/src/certificates/evidence.ts`) alimenta a emissão, o `/verify` e o PDF; os dois lados não divergem.
- `evidenceHash` vive no `@cp/shared/evidence`, que roda no navegador e no servidor. Usa WebCrypto (`globalThis.crypto.subtle.digest('SHA-256')`), disponível nos dois sem `node:*`, então é **assíncrona**: `evidenceHash(evidence): Promise<string>`. Uma implementação de SHA-256 própria foi descartada: criptografia caseira não se justifica quando a plataforma já oferece a primitiva. Os testes comparam com `node:crypto`.
- O hash **não é gravado** na tabela: assim como `holder`, `score` e os outros campos, o payload é remontado do banco a cada `/verify`. Se alguém alterar uma evidência no banco, o hash remontado muda e a assinatura deixa de conferir. O navegador também recalcula o hash das evidências recebidas e compara com `payload.evidenceHash`.
- Imutabilidade verificada: `shareEvidence` só é gravado no `finalize` (`updateMany` condicionado a `ASSESSING`; chamadas seguintes não o sobrescrevem). `repoUrl`/`commitSha` só mudam no reenvio do prático a partir de `FAILED_AI` (ADR 0022) e `aiReview` só é escrito enquanto a avaliação está `AWAITING_AI`; os turnos da entrevista e suas notas só são escritos antes de a entrevista ir a `COMPLETED`. Todos estes estados antecedem a emissão (`CERTIFIED` exige as três avaliações `COMPLETED`).
- Custo assumido: mudar à mão uma dessas evidências depois da emissão (ex.: corrigir `commitSha` por suporte) invalida o certificado. É o comportamento desejado; correção exige reemitir.

**2. `SigningKey.retiredAt`.**
- Coluna `retiredAt TIMESTAMP(3) NULL`; `/.well-known/cert-keys.json` expõe `retiredAt` (ISO 8601 ou `null`) em cada chave.
- A regra vale **no servidor e no navegador**. A página `/verify` decide o selo pelo `signatureValid` da API, então `GET /verify/:code` devolve `signatureValid = false` quando a chave tem `retiredAt` e `issuedAt >= retiredAt` (`issuedWithinKeyLifetime`); o navegador aplica a mesma regra sobre o `cert-keys.json` e mostra o motivo.
- Regra de verificação: chave com `retiredAt = null` e `active = true` → vale; chave aposentada: `issuedAt < retiredAt` → válido, com a nota "chave aposentada em …"; `issuedAt >= retiredAt` → inválido.
- `ensureSigningKey` continua sem reativar chave: `active = false` com a mesma chave pública lança erro e exige um novo `CERT_SIGNING_KEY_ID`.
- Caso `active = false` e `retiredAt = null` (chave desativada sem data): tratado como chave aposentada **sem data**. O navegador aceita o certificado só com uma nota ("chave aposentada, sem data"), sem o ✓ pleno, e a API não invalida (`signatureValid` não muda): é decisão de produto endurecer isso. Recomendação operacional: **sempre preencher `retiredAt` ao desativar uma chave**. Como não há certificado em produção, não há backfill.
- `ensureSigningKey` também recusa chave com `retiredAt` preenchido (mesmo erro orientando a usar um novo `CERT_SIGNING_KEY_ID`).
- Aposentar é um procedimento manual de operação (`docs/deploy.md`); endpoint de admin fica fora do escopo.
- Limite conhecido: `issuedAt` vem do próprio payload assinado. Se a chave **vazou**, quem a tiver pode forjar um `issuedAt` anterior. Nesse caso, aposente com `retiredAt` no momento do primeiro uso indevido possível e revogue os certificados suspeitos (`status = REVOKED`); `retiredAt` cobre a rotação normal, não substitui a revogação.

## Alternativas consideradas
- **Guardar o hash na tabela `Certificate`:** detectaria edição só das evidências, mas deixaria o hash divergente dos demais campos (que são remontados) e criaria uma segunda fonte da verdade. Descartado.
- **SHA-256 próprio, síncrono, no shared:** evitaria o `await`, mas é criptografia caseira para manter maior. Descartado (foi a primeira versão do PR, trocada na auditoria).
- **Assinar o objeto de evidências por inteiro dentro do payload:** incha o payload e o QR/PDF, e expõe trechos da entrevista mesmo sem `shareEvidence`. Descartado.
- **Aposentar só com `active = false` (status quo):** não distingue emitidos antes e depois. Descartado.

## Consequências
- Todo certificado novo carrega `evidenceHash`; testes e fixtures de payload passam a incluí-lo.
- O `/verify` e o PDF dependem do mesmo `buildEvidence`; qualquer mudança nele muda o hash e deve vir com ADR.
- O front passa a recalcular o hash e a ler `retiredAt`; o aviso "evidências fora da assinatura" é substituído por "Evidências conferidas".
- Uma migration (`20261213130000_signing_key_retired_at`), reversível com `DROP COLUMN`.
