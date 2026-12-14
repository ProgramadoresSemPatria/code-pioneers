# 0030 — Relatório de violação da CSP

- **Status:** aceita · 2026-12-13 · P24 (item herdado da P20b, ADR 0018)

## Contexto
A CSP do web (ADR 0018) bloqueia scripts sem nonce, mas uma violação em produção só aparece no console do navegador do aluno: nós não ficamos sabendo. A API só aceita `application/json` (`jsonOnly`), e os navegadores enviam relatórios como `application/csp-report` (formato antigo, `report-uri`) ou `application/reports+json` (Reporting API, `report-to`).

## Decisão
- **Rota `POST /csp-report` na API** (`apps/api/src/csp-report/`), alcançada pelo navegador em `/api/csp-report` via o proxy do web (ADR 0020), como qualquer outra rota. Sem sessão.
- **Exceção estreita no `jsonOnly`:** só `POST /csp-report` com um dos dois tipos de relatório. O middleware `cspReportBody` lê esse corpo (limite de 10 KB → 413; JSON inválido → 400). Qualquer outro tipo nessa rota → 415; os tipos de relatório em outras rotas continuam 415.
- **Resposta 204** e **rate limit de 30/min por IP** (`ThrottlerGuard`, IP do `x-client-ip`).
- **Log só com campos fechados** (`summarizeCspReports`): diretiva (`[a-z-]`), origem bloqueada (só a origem http/https ou o nome do esquema/palavra-chave, como `inline`, `eval` ou `data`), caminho da página sem query nem fragmento (com o token da liberação mascarado) e `disposition`. No máximo 10 violações por relatório. Nada do corpo vai cru para o log; nada é gravado no banco.
- **Web:** a CSP ganha `report-uri /api/csp-report; report-to csp` e as páginas levam `Reporting-Endpoints: csp="/api/csp-report"`. `report-to` vale no Chromium; `report-uri` cobre Firefox e Safari.

## Alternativas
- **Serviço externo de relatórios (report-uri.com, Sentry):** dependência e dado do aluno fora da nossa infraestrutura.
- **Route handler no Next:** o web não tem log persistente; a API já tem o throttle e o mascaramento de log.
- **Rodar antes em `Content-Security-Policy-Report-Only`:** a CSP já está em vigor desde a P20b e o E2E cobre as telas; o relatório serve para descobrir o que o E2E não vê.
- **Gravar no banco:** sem necessidade no MVP; o log do Railway basta.

## Consequências
- Violações em produção aparecem no log da `api` como `csp-violation {...}` (contexto `CspReport`).
- Qualquer pessoa pode mandar relatórios falsos pela Vercel; o limite por IP e o resumo fechado impedem flood de log e injeção de conteúdo arbitrário.
- O web segue sem dar acesso direto à API: o relatório passa pelo proxy com o segredo, como o resto.
