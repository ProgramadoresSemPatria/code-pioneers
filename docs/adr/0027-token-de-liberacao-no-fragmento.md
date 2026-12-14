# 0027 — Token de liberação no fragmento da URL

- **Status:** aceita · 2026-12-13

## Contexto
A ADR 0010 pôs o token de liberação no path (`/certificado/liberar/<token>`). Um path vai ao servidor em cada request, então o token pode aparecer em:
- `?next=` do login, quando o aluno abre o link sem sessão;
- logs de acesso (CDN, proxy, Vercel, Railway);
- o header `Referer` de qualquer request que a página dispare antes de o `Referrer-Policy` do Next 16 entrar em vigor.

O token é de uso único e só vale com o código, mas não precisa circular por esses lugares. Não há certificado em produção, então não é preciso manter o formato antigo.

## Decisão
- A API monta o link como `${PUBLIC_WEB_URL}/certificado/liberar#<token>`. O fragmento não é enviado pelo navegador ao servidor, nem no `Referer`.
- `releaseViewSchema` (`@cp/shared/dto/result`) só aceita essa forma: origem permitida pelo `webUrl`, path exato `/certificado/liberar`, sem query e fragmento com 43 caracteres base64url. Token no path, query ou fragmento malformado são rejeitados.
- O web lê o token de `location.hash`, limpa o fragmento na hora com `history.replaceState` e envia o token no corpo do `POST /certificates/release` (`{ token, code }`, sem mudança na API).
- Sem sessão: o web guarda o token em `sessionStorage`, redireciona para `/login?next=/certificado/liberar` (sem token) e, na volta, consome o token e o apaga.
- A rota `/certificado/liberar/[token]` é removida, sem compatibilidade com o formato antigo.
- `redactSensitiveText` passa a mascarar também `/certificado/liberar#<token>`; mantém o mascaramento do path antigo.

## Alternativas
- **Manter o token no path e confiar só no `Referrer-Policy`:** não cobre `?next=` nem logs de acesso.
- **Token em query string:** vai ao servidor e aos logs, igual ao path.
- **Redirecionar o path antigo para o fragmento:** o token já teria passado pelo servidor; e não há link antigo a preservar.
- **Entregar só o código, sem link:** piora a usabilidade e muda o modelo da ADR 0010.

## Consequências
- O token não chega a logs, `?next=` nem `Referer`. O `replaceState` só troca a entrada da aba: o histórico global do navegador pode manter a URL com o fragmento (risco aceito: o token sozinho não serve sem o código de liberação). Se houver login, o token fica no `sessionStorage` da aba por até 15 minutos ou até ser consumido; o logout o apaga, e o web também ouve `hashchange` na página.
- Um link com fragmento só funciona com JavaScript ligado (a leitura é no cliente).
- A ADR 0010 continua valendo, exceto o formato do link.
- O web precisa da página `/certificado/liberar`, da remoção da rota `[token]` e do fluxo pelo `sessionStorage` (parte do frontend deste PR).
