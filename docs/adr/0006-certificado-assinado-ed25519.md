# 0006 — Certificado assinado com Ed25519 e verificação independente

- **Status:** aceita · 2026-12-07

## Contexto
A empresa precisa confiar no certificado mesmo sem confiar no nosso site.

## Decisão
- **Código:** `TL` + trilha (`FS`/`AI`/`DE`) + ano (prefixo literal) + 12 caracteres Crockford, sendo o último o dígito verificador Luhn mod 32. A entrada aceita minúsculas, sem hífens e `O`/`0` trocados.
- **Assinatura:** payload JSON canônico (chaves ordenadas) assinado com Ed25519 (`node:crypto`), em base64url, com `payloadHash` SHA-256.
- **Chaves:** a pública fica em `/.well-known/cert-keys.json`; a privada, só em variável de ambiente.
- **Verificação:** `/verify` refaz o payload a partir das colunas e verifica no servidor **e no navegador** (WebCrypto).
- **PDF:** gerado na hora em `GET /certificates/:code/pdf`. Nada fica armazenado.
- **Emissão:** acontece quando o aluno usa o link + código de liberação (ADR 0010). Idempotente por matrícula.
- **Revogação:** feita por admin, com motivo.

## Alternativas consideradas
- **NFT ou blockchain:** caro e não acrescenta nada à assinatura.
- **Só um código consultável, sem assinatura:** depende do site no ar.
- **Guardar o PDF em S3:** um serviço a mais sem necessidade, já que o PDF é reconstruído do certificado assinado.
- **Open Badges 3.0:** fica no backlog.

## Consequências
- Trocar de chave exige manter as antigas publicadas (`active: false`).
- Gerar o PDF custa alguns milissegundos por download.
