# 0030 — Vídeo de apoio nas aulas

- **Status:** aceita · 2026-12-13

## Contexto
As 18 aulas das 3 trilhas são de texto (`type: "TEXT"`). O texto é a fonte do "Resumo para a IA" e da checagem de entendimento. A P37 acrescenta um vídeo de explicação a cada aula. O modelo já prevê aulas `VIDEO` (`contentUrl`, concluídas com `watchedSeconds ≥ 0,8 × durationSec`, P11). Até agora, porém, a tela mostrava vídeo **ou** texto, nunca um como apoio do outro.

Em vez de gravar, a P37 usa vídeos prontos do YouTube, de outros canais, de preferência em pt-BR. Isso tem três consequências:
- não controlamos o vídeo: ele pode sair do ar, ficar privado ou mudar;
- não podemos revisar nem editar a legenda;
- publicar a transcrição literal do vídeo de outra pessoa reproduz obra de terceiros.

## Decisão
- **Opção A:** a aula continua `TEXT` e só conclui com "Marcar como lida". O vídeo aparece acima do texto como apoio opcional e não muda a regra de conclusão. Segundos assistidos não concluem aula `TEXT`.
- O vídeo é o campo opcional `video` da aula no `trail.json`: `{ url, title, channel, durationSec, guide, reviewed }`. `type: "VIDEO"` continua usando `contentUrl` e não aceita `video`.
- Só aceitamos URL `https` do YouTube (`www.youtube.com`, `youtube.com`, `m.youtube.com`, `youtu.be`, `www.youtube-nocookie.com`) com id válido. O embed é sempre em `youtube-nocookie.com`, sem `enablejsapi` (não há rastreio), com legenda em pt ligada por padrão (`cc_load_policy=1&cc_lang_pref=pt`).
- Créditos sempre visíveis: título do vídeo, canal e link "Assistir no YouTube".
- **Idioma:** o vídeo é em pt-BR sempre que houver um adequado. Quando não houver, aceita-se vídeo em inglês; o guia avisa isso logo no início e explica como ligar a tradução automática da legenda no player.
- **Guia do vídeo** no lugar da transcrição: `content/<trilha>/videos/<aula>.md`, escrito por nós, com as seções "Sobre o vídeo", "Relação com a aula" e "Pontos de atenção". O guia não contradiz o texto da aula nem ensina o que está fora do "Resumo para a IA". Ele aparece na página num bloco expansível.
- **Acessibilidade:** o vídeo é identificado na página como alternativa ao texto ("Vídeo de apoio (opcional). O texto da aula traz todo o conteúdo."), e o texto completo da aula está na mesma página. Assim valem as exceções da WCAG 2.1 para "mídia como alternativa a texto" (1.2.1, 1.2.2, 1.2.3).
- **Revisão cruzada obrigatória:** cada vídeo entra com `reviewed: false`. O `content:check --require-complete` reprova até que alguém do time assista, confira a precisão técnica e a coerência com o texto e marque `reviewed: true`, como já é feito com as questões.
- Vídeo e guia são lidos do `content/` pela API a cada pedido, como o markdown da aula. Nada muda no banco nem no seed.

## Alternativas
- **Opção B (aula vira `VIDEO`, exige 80% assistido):** descartada. A conclusão ficaria presa a um vídeo que não controlamos; se ele sair do ar, o aluno trava. O texto passaria a ser material de apoio, mas é ele que alimenta a IA.
- **Gravar vídeos próprios num canal do projeto:** adiado. Dá controle de legenda e transcrição, mas custa 18 gravações. Se for feito depois, basta trocar `video.url` e o guia.
- **Transcrição literal do vídeo de terceiros:** descartada por direitos autorais. O guia cumpre o papel de texto de apoio.
- **Guardar o vídeo no banco (`Lesson`):** exigiria migration, e o vídeo é conteúdo como o markdown, que já vem do `content/`.

## Consequências
- Um vídeo removido ou privado só quebra o iframe; texto, conclusão e checagem continuam funcionando. O guia e o `content:check` não detectam isso sozinhos: a revisão periódica do conteúdo precisa abrir os vídeos.
- A legenda depende do canal de origem; a página não promete legenda revisada.
- O guia é escrito sem que o autor necessariamente assista ao vídeo inteiro. O que depender disso fica marcado "a confirmar na revisão" até a revisão cruzada.
- A CSP não muda (`frame-src https://www.youtube-nocookie.com` já existe).
- O tutor de IA (P36) pode usar o guia como contexto, nunca o vídeo.
