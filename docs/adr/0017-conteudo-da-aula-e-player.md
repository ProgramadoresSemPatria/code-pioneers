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

## Adendo (2026-12-12): aviso de captura de integridade
- **Onde aparece:** (1) no painel "Explique com suas palavras", logo abaixo do campo e ligado a ele por `aria-describedby`; (2) no diálogo de inscrição, depois de "Você só pode cursar uma trilha. Confirmar?".
- **Informativo:** é só texto (`muted`, 13 px), sem botão "Entendi" e sem bloquear nada; o consentimento não é pré-condição técnica da captura.
- **O que é registrado** (conferido em `apps/web/src/lib/integrity/` e no schema `@cp/shared/dto/integrity`): `paste` (tamanho do trecho colado), `fast_typing` (contagem e janela de tempo) e `tab_blur` (duração em ms). **O que não é:** o texto digitado ou colado, nem o conteúdo da área de transferência.
- **A resposta da checagem é salva:** o texto enviado fica em `ComprehensionCheck.responseText` e vai para a IA corrigir. O aviso do painel diz isso ("Sua resposta é salva para a correção") e limita a captura de integridade a números (tamanho e tempo), nunca o conteúdo.
- O aviso da inscrição cita "avaliações" porque antecipa a captura na tela de prova, que ainda não existe.
- Se a captura passar a registrar outro sinal, o texto do aviso muda junto.
