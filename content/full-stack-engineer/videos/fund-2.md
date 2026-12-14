## Sobre o vídeo

Episódio do Dicionário do Programador (Código Fonte TV), de 2020, sobre JWT (JSON Web Token): o que é e como é usado na autenticação e na troca de informações entre sistemas.

## Relação com a aula

O vídeo cobre só uma das duas opções que a aula compara: o token (JWT). A aula também ensina a guardar senhas com hash próprio para senhas e a usar sessão no servidor, e explica quando escolher sessão ou token.

## Pontos de atenção

- No JWT o servidor não guarda estado, então é difícil revogar o token antes de ele expirar: um token vazado vale até lá, como a aula explica.
- Na aula, JWT tem validade curta e alguma forma de revogação. Evite guardá-lo em `localStorage`, onde um XSS consegue lê-lo.
- Para uma aplicação web com um backend, a aula considera a sessão em cookie `HttpOnly` a escolha mais simples e segura.
- A aula também trata de hash de senha (nada de MD5 ou SHA-256 puro) e de cookies com `HttpOnly`, `Secure` e `SameSite`. Esses pontos vêm do texto, não do vídeo.
- A confirmar na revisão: o que o vídeo recomenda sobre onde guardar o token.
