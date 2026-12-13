# Autenticação e sessões

## Objetivo

Ao final, você consegue implementar cadastro, login e rotas protegidas guardando as senhas com hash, e escolher entre sessão no servidor e token (JWT) sabendo as consequências de cada um.

## Explicação

Você faz login em um site, navega por dez páginas e em nenhuma delas digita a senha de novo. Só que o HTTP não tem memória (lembra da aula anterior?), então algo faz o servidor reconhecer você a cada clique. Entender o que é esse "algo" e como guardar a senha sem criar um desastre é o centro desta aula.

### Autenticação e autorização

São duas perguntas diferentes. **Autenticação** é "quem é você?": provar a identidade, normalmente com e-mail e senha. **Autorização** é "o que você pode fazer?": decidir se essa pessoa pode ler ou alterar aquele recurso. Esta aula trata da primeira; a segunda volta na aula de segurança.

### Como guardar a senha

Nunca guarde a senha em texto: quem vazar o banco leria todas. Guarde um **hash**, o resultado de uma função de mão única que transforma a senha em uma sequência que não dá para desfazer. No login, você calcula o hash da senha digitada e compara com o guardado.

Mas nem todo hash serve. Funções como SHA-256 são feitas para serem rápidas, e isso ajuda quem ataca: com um banco vazado, ele testa bilhões de palpites por segundo. Para senhas use funções **deliberadamente lentas e com sal**: argon2id, scrypt ou bcrypt. O **sal** é um valor aleatório gerado para cada senha e guardado junto do hash. Ele garante que duas pessoas com a mesma senha tenham hashes diferentes e que uma tabela pré-calculada não sirva de nada. O exemplo usa scrypt, que já vem no Node.js; em um projeto real, argon2id é a recomendação mais comum.

Dois cuidados no login: responda **a mesma mensagem** quando o e-mail não existe e quando a senha está errada (senão você entrega a lista de contas cadastradas), e limite o número de tentativas para dificultar a adivinhação por força bruta.

### Sessão: o servidor lembra de você

No modelo de **sessão**, depois de um login válido o servidor gera um identificador aleatório e longo, guarda no servidor quem é o dono dele e entrega o identificador ao navegador em um **cookie**. Daí em diante o navegador envia o cookie sozinho a cada requisição, e o servidor procura o identificador para saber quem você é. Como o estado fica no servidor, **encerrar a sessão é fácil**: apagar o registro basta, no logout, na troca de senha ou quando a conta é bloqueada.

O cookie precisa de três atributos: `HttpOnly` (o JavaScript da página não consegue ler, o que limita o estrago de um XSS), `Secure` (só trafega por HTTPS) e `SameSite` (o navegador não o envia em requisições disparadas por outros sites, o que barra boa parte dos ataques de CSRF, em que um site malicioso faz o seu navegador agir no site em que você está logado).

### JWT: o token carrega a identidade

No modelo com **JWT**, o servidor entrega um token assinado que contém os dados (quem é o usuário e até quando vale). A cada requisição o servidor só confere a assinatura, sem consultar nada guardado. Isso é útil quando vários serviços independentes precisam reconhecer o mesmo usuário sem compartilhar uma tabela de sessões. O preço: **é difícil revogar**. Um token válido continua válido até expirar, mesmo depois do logout ou da troca de senha, a menos que você volte a guardar estado (uma lista de tokens revogados), o que anula parte da vantagem. Outro risco comum é guardar o token em `localStorage`, onde qualquer script injetado o lê.

Para uma aplicação web com um backend só, sessão em cookie `HttpOnly` costuma ser a escolha mais simples e segura. JWT se justifica em arquiteturas com vários serviços, desde que você aceite as consequências: validade curta, renovação e alguma forma de revogação.

## Exemplo

Primeiro o módulo de senha, com sal aleatório e comparação em tempo constante (o tempo de resposta não revela quantos bytes da senha acertaram):

```ts
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const TAMANHO = 64;

// Guarda "sal:hash". O sal é aleatório por senha: duas pessoas com a mesma senha
// terminam com hashes diferentes, e uma tabela pré-calculada não serve de nada.
export async function hashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = (await scrypt(senha, sal, TAMANHO)) as Buffer;
  return `${sal.toString('hex')}:${hash.toString('hex')}`;
}

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  const [salHex, hashHex] = guardado.split(':');
  if (!salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const calculado = (await scrypt(senha, Buffer.from(salHex, 'hex'), TAMANHO)) as Buffer;
  // Comparação em tempo constante: o tempo de resposta não revela quantos bytes acertaram.
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}
```

Agora cadastro, login, rota protegida e logout com sessão em cookie. As sessões ficam em memória para o exemplo; em produção ficariam no banco ou no Redis:

```ts
import { randomBytes } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import { z } from 'zod';
import { conferirSenha, hashSenha } from './senha.ts';

type Usuario = { id: number; email: string; senhaHash: string };

const credenciais = z.strictObject({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  senha: z.string().min(8).max(128),
});

const DIA_MS = 24 * 60 * 60 * 1000;
const NOME_COOKIE = 'sid';

export async function criarApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  const usuarios = new Map<string, Usuario>(); // chave: e-mail
  const sessoes = new Map<string, { usuarioId: number; expiraEm: number }>(); // chave: id da sessão
  let proximoId = 1;

  // Hash de uma senha qualquer, calculado uma vez. Quando o e-mail não existe, conferimos
  // contra ele para gastar o mesmo tempo e não revelar quais e-mails têm conta.
  // scrypt com os parâmetros padrão do Node, só para o exemplo; em produção, prefira argon2id ou ajuste o custo.
  const hashFalso = await hashSenha('senha-que-ninguem-usa');

  const abrirSessao = (res: express.Response, usuarioId: number) => {
    // Id novo a cada login: 32 bytes aleatórios, impossível de adivinhar.
    const id = randomBytes(32).toString('base64url');
    sessoes.set(id, { usuarioId, expiraEm: Date.now() + DIA_MS });
    res.cookie(NOME_COOKIE, id, {
      httpOnly: true, // JavaScript da página não lê o cookie (limita o estrago de um XSS)
      secure: process.env.NODE_ENV === 'production', // em produção, só trafega por HTTPS
      sameSite: 'lax', // não vai em POSTs disparados por outros sites (barra CSRF simples)
      maxAge: DIA_MS,
    });
  };

  app.post('/registro', async (req, res) => {
    const entrada = credenciais.safeParse(req.body);
    if (!entrada.success) {
      res.status(422).json({ erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'Informe e-mail válido e senha de 8 a 128 caracteres.' } });
      return;
    }
    // 409 revela que o e-mail tem conta: é um compromisso comum no cadastro. No login, nunca revele.
    // (Aqui há uma corrida entre este teste e o set abaixo; num banco real, a restrição UNIQUE resolve.)
    if (usuarios.has(entrada.data.email)) {
      res.status(409).json({ erro: { codigo: 'EMAIL_EM_USO', mensagem: 'Este e-mail já está cadastrado.' } });
      return;
    }
    const usuario = { id: proximoId++, email: entrada.data.email, senhaHash: await hashSenha(entrada.data.senha) };
    usuarios.set(usuario.email, usuario);
    abrirSessao(res, usuario.id);
    res.status(201).json({ id: usuario.id, email: usuario.email }); // nunca devolva o hash
  });

  app.post('/login', async (req, res) => {
    const entrada = credenciais.safeParse(req.body);
    const usuario = entrada.success ? usuarios.get(entrada.data.email) : undefined;
    const ok = entrada.success && (await conferirSenha(entrada.data.senha, usuario?.senhaHash ?? hashFalso));
    if (!usuario || !ok) {
      // A mesma resposta para "e-mail não existe" e "senha errada".
      res.status(401).json({ erro: { codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'E-mail ou senha incorretos.' } });
      return;
    }
    abrirSessao(res, usuario.id);
    res.json({ id: usuario.id, email: usuario.email });
  });

  // Middleware: só deixa passar quem tem uma sessão válida. Autenticação = "quem é você?".
  const exigirLogin: express.RequestHandler = (req, res, next) => {
    const id = req.cookies?.[NOME_COOKIE] as string | undefined;
    const sessao = id ? sessoes.get(id) : undefined;
    if (!id || !sessao || sessao.expiraEm < Date.now()) {
      if (id) sessoes.delete(id);
      res.status(401).json({ erro: { codigo: 'NAO_AUTENTICADO', mensagem: 'Faça login para continuar.' } });
      return;
    }
    const usuario = [...usuarios.values()].find((u) => u.id === sessao.usuarioId);
    if (!usuario) {
      sessoes.delete(id);
      res.status(401).json({ erro: { codigo: 'NAO_AUTENTICADO', mensagem: 'Faça login para continuar.' } });
      return;
    }
    res.locals.usuario = usuario;
    next();
  };

  app.get('/eu', exigirLogin, (_req, res) => {
    res.json({ id: res.locals.usuario.id, email: res.locals.usuario.email });
  });

  app.post('/logout', (req, res) => {
    const id = req.cookies?.[NOME_COOKIE] as string | undefined;
    if (id) sessoes.delete(id); // invalida no servidor, não só apaga o cookie do navegador
    res.clearCookie(NOME_COOKIE);
    res.status(204).end();
  });

  return app;
}
```

Para testar, instale `npm install express cookie-parser zod` e suba o app com este arquivo (`criarApp` é assíncrono porque calcula um hash de antemão):

```ts
import { criarApp } from './auth.ts';

const app = await criarApp();
app.listen(3000, () => console.log('API em http://localhost:3000'));
```

Rode com `node servidor-auth.ts` e use o `curl` guardando o cookie em um arquivo:

```bash
curl -i -c cookies.txt -X POST localhost:3000/registro -H 'content-type: application/json' \
  -d '{"email":"ana@exemplo.com","senha":"senha-forte-1"}'   # 201 e Set-Cookie com HttpOnly
curl -b cookies.txt localhost:3000/eu                         # 200: reconhece você
curl localhost:3000/eu                                        # 401: sem cookie
curl -b cookies.txt -X POST localhost:3000/logout             # 204
curl -b cookies.txt localhost:3000/eu                         # 401: a sessão foi invalidada no servidor
```

## Armadilhas comuns

- **Guardar senha em texto ou com hash rápido (MD5, SHA-256 puro).** Acontece por parecer "criptografia suficiente". Quem vaza o banco quebra a maioria das senhas em horas. Use argon2id, scrypt ou bcrypt, sempre com sal.
- **Mensagens diferentes para "e-mail não existe" e "senha errada".** Parece mais amigável, mas permite descobrir quais e-mails têm conta (enumeração de usuários). Responda a mesma coisa nos dois casos e, de preferência, gaste o mesmo tempo.
- **Cookie de sessão sem `HttpOnly`, `Secure` ou `SameSite`.** Acontece porque tudo funciona sem eles em desenvolvimento. Em produção, sem esses atributos o cookie fica exposto a scripts, a redes sem HTTPS e a requisições de outros sites.
- **JWT em `localStorage`, sem expiração curta e sem como revogar.** Acontece por copiar tutoriais. Um XSS ou um vazamento dá acesso por tempo indeterminado. Use validade curta e, se a revogação for necessária, guarde estado no servidor.
- **Logout que só apaga o cookie.** O identificador continua válido no servidor, e quem o copiou segue logado. Invalide a sessão no servidor.

## Explique com suas palavras

Seu time quer trocar as sessões em cookie por JWT "porque é mais moderno". Que perguntas você faria antes de aceitar, o que o time ganharia e perderia com a troca, e o que muda no logout e na troca de senha?

## Resumo para a IA

- Autenticação é provar quem você é; autorização é decidir o que você pode fazer. São perguntas diferentes.
- A senha nunca é guardada em texto: guarda-se um hash com sal, calculado por uma função lenta própria para senhas (argon2id, scrypt ou bcrypt), e não por um hash rápido como SHA-256 puro.
- Login com e-mail inexistente e com senha errada devolve a mesma resposta, para não revelar quais contas existem, e as tentativas devem ser limitadas.
- Na sessão, o servidor guarda o estado e entrega ao navegador um identificador aleatório em cookie; como o servidor controla o estado, invalidar a sessão (logout, troca de senha) é simples.
- No JWT, a identidade vai dentro do token assinado e o servidor não guarda estado; escala bem entre serviços, mas é difícil revogar antes de expirar e um token vazado vale até lá.
- O cookie de sessão deve ter `HttpOnly` (JavaScript não lê), `Secure` (só HTTPS) e `SameSite` (reduz CSRF).
- O logout correto invalida a sessão no servidor, e não apenas apaga o cookie do navegador.
- Não há resposta única, mas para uma aplicação web com um backend a sessão em cookie `HttpOnly` costuma ser a escolha mais simples e segura; JWT faz sentido com vários serviços independentes, aceitando as consequências (validade curta, renovação e alguma forma de revogação).
