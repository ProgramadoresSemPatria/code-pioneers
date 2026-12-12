# 0017 — Conteúdo da aula e player (P20)

- **Status:** aceita · 2026-12-11

## Contexto
A tela de aula (P20) precisa do texto da aula, da URL do vídeo, do progresso e da checagem atual. A visão geral da matrícula (`enrollmentOverviewSchema`) só traz títulos e flags, e o markdown fica em `content/` (ADR 0009), lido só pela API. Além disso, a aula pode ter vídeo do YouTube, que precisa de eventos de reprodução para contar o progresso sem carregar JS de terceiro na nossa origem.

## Decisão
1. **`GET /lessons/:id` devolve a aula (`lessonViewSchema`, em `@cp/shared/dto/enrollment`).** Campos: `id`, `title`, `type`, `durationSec`, `contentUrl` (só VIDEO, https), `markdown`, `explainPrompt`, `module`, `progress` e `comprehension` (tentativa atual com `checkId`, ou `null`). O servidor remove do markdown as seções "Explique com suas palavras" (vira `explainPrompt`) e "Resumo para a IA" (nunca vai ao navegador). Erros: módulo travado → 403 `MODULE_LOCKED`; aula inexistente ou de trilha sem matrícula do aluno → 404 `NOT_FOUND`.
2. **Markdown renderizado com `react-markdown`, sem `rehype-raw`:** HTML cru no conteúdo não é interpretado. A dependência entra num PR só dela; a P21 reaproveita o componente.
3. **YouTube por `postMessage`, sem script de terceiro:** iframe `youtube-nocookie.com` com `enablejsapi=1`; a página aceita só mensagens cuja origem é a do YouTube e cujo `source` é o `contentWindow` do iframe. O rastreador soma apenas avanços de 0 a 2 s entre leituras, então pular o vídeo não conta como assistido.

## Alternativas consideradas
- Enviar o markdown dentro da visão geral da matrícula: pesa a resposta e expõe todas as aulas, inclusive de módulos travados.
- A web ler `content/` direto: duplica a regra de travamento e arrisca vazar o "Resumo para a IA".
- Script `iframe_api` do YouTube: JS de terceiro na nossa origem, contra a CSP.
- `rehype-raw` ou `dangerouslySetInnerHTML`: abre XSS por conteúdo.

## Consequências
- A P11 implementa a rota (e o fatiamento do markdown); até lá a P20 consome com mock do contrato.
- A CSP futura precisa de `frame-src https://www.youtube-nocookie.com`.
- `react-markdown` sem `rehype-raw`; qualquer plugin novo exige revisão.
- O contrato é `strictObject`: campo novo exige mudar o schema, o que evita vazar gabarito por engano.

## Adendo (2026-12-12)
- `tab_blur` é contado enquanto o painel de checagem de entendimento está montado, por decisão do time (não se restringe a janela de escrita).
- Sair da página (recarregar, fechar, navegar) nunca gera evento: no `pagehide` e ao desmontar, o blur aberto é descartado e só a fila é enviada.
- Um blur real (hidden → visible) tem `durationMs` limitado a 86 400 000 ms, para um valor absurdo não invalidar o lote inteiro.
- O envio de progresso por `keepalive` lê a resposta: se o servidor marcou a aula como concluída, a checagem é liberada.
