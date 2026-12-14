# 0010 — Liberação do certificado por link + código, sem e-mail

- **Status:** aceita · 2026-12-07

## Contexto
O plano anterior emitia o certificado automaticamente na aprovação e mandava o PDF por e-mail (SMTP com Resend em produção e Mailpit localmente). Isso traz domínio verificado, entregabilidade, um serviço a mais no docker-compose e um job só para isso. O time decidiu **não usar e-mail**. O aprovado precisa de um jeito seguro de obter o certificado.

## Decisão
Na aprovação, a matrícula vai para `APPROVED` e a API gera uma **liberação**:

| Peça | Formato | Onde fica |
|---|---|---|
| Link | `/certificado/liberar#<token>` (ver ADR 0029; antes era no path), token de 32 bytes aleatórios em base64url | só na resposta ao aluno; no banco, `sha256(token)` |
| Código de liberação | 12 caracteres Crockford, exibido `XXXX-XXXX-XXXX` | só na resposta ao aluno; no banco, `sha256(código)` |

- O link e o código aparecem **uma única vez**, na tela de resultado.
- O **próprio aluno, logado**, abre o link e digita o código (`POST /certificates/release`). A API confere o hash em tempo constante, a validade (7 dias), as tentativas (no máximo 5) e se a liberação já foi usada. Depois, **assina o certificado na hora** e a matrícula vai para `CERTIFIED`.
- Liberação de outro aluno → 404. Usar de novo → devolve o mesmo código público.
- Perdeu ou expirou: `POST /enrollments/:id/release` gera um novo link e um novo código; os anteriores param de funcionar.
- A assinatura roda no request (rápida, sem IA). A fila BullMQ fica só para a IA.
- A página do link usa `Referrer-Policy: no-referrer` e `noindex`. Token e código nunca vão para log.

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  Aluno->>API: POST /enrollments/:id/finalize
  API-->>Aluno: APPROVED + link + código (só agora)
  Aluno->>API: POST /certificates/release { token, code }
  API->>API: hash confere · não expirou · < 5 tentativas · não usado
  API->>API: assina Ed25519 → CERTIFIED
  API-->>Aluno: { code } → /verify/:code · Baixar PDF
```

## Alternativas consideradas
- **E-mail com o PDF (plano anterior):** depende de SMTP e domínio verificado, e soma um serviço local e um job.
- **Um admin libera:** mais controle, mas trava o aluno e exige alguém disponível na demo.
- **Link sem login:** mais simples, mas qualquer pessoa com o link emitiria o certificado.
- **Emitir direto na aprovação, sem liberação:** perde o passo explícito de confirmação que o time pediu.

## Consequências
- Saem SMTP, Resend, Mailpit, `nodemailer`, `mailer.ts`, `SMTP_URL`, `MAIL_FROM` e o job `certificate.issue`.
- Entram a tabela `CertificateRelease` e o status `APPROVED` (incluído no índice de "1 matrícula ativa").
- Se o aluno fechar a tela sem anotar, ele gera um novo link e código. Nada se perde.
- O aluno precisa guardar o código: a tela avisa e oferece "Copiar".
