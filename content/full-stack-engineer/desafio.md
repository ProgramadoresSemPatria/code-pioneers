# Desafio prático: Full Stack Engineer

## Contexto

Uma pequena empresa quer que cada pessoa registre as próprias despesas e veja, no fim do mês, para onde o dinheiro foi. Falta o sistema: uma API que guarda os dados com segurança e uma tela simples para usá-lo. Você entrega os dois, de ponta a ponta, como entregaria a uma equipe real: com o código organizado, testado e documentado para que outra pessoa consiga rodar e continuar.

As seis aulas da trilha cobrem a base: HTTP e REST, autenticação, banco relacional, segurança, testes, índices, cache e filas. A tela, a ferramenta de migrações do banco e a configuração de CORS não têm aula própria: use a documentação do framework e das bibliotecas que escolher. Se travar nos demais pontos, volte à aula correspondente.

## O que construir

O **Controle de despesas**, composto por:

1. Uma **API REST** com cadastro, login e rotas protegidas, que guarda despesas e categorias em um banco relacional e gera um relatório mensal.
2. Uma **tela web** que consome essa API: entrar na conta, listar, criar, editar e remover despesas, e ver o relatório do mês.

O contrato mínimo da API (rotas, métodos, status e formato dos dados) está em `amostras/contrato-api.yaml`, no padrão OpenAPI. Siga-o: a avaliação confere, **no código**, se sua API segue o que ele descreve (o código não é executado). Você pode acrescentar rotas e campos, mas não mudar o que está lá.

O trabalho foi pensado para cerca de 12 a 20 horas, e o conjunto obrigatório já ocupa boa parte delas. Se o tempo apertar, priorize os requisitos obrigatórios e deixe os opcionais de fora: um conjunto menor e bem feito vale mais do que muita coisa pela metade.

## Requisitos

### Obrigatórios

**API e dados**

- Cadastro, login, logout e `GET /eu`. A senha é guardada com hash lento e com sal. Use sessão em cookie `HttpOnly` ou JWT (neste caso, também em cookie `HttpOnly`, nunca em `localStorage`); o nome do cookie é livre. Seja qual for sua escolha, explique no README por que a fez.
- Despesas com descrição, valor em **centavos inteiros**, data e categoria. Categorias pertencem a quem as criou.
- CRUD completo de despesas, com validação de toda entrada (tipos, tamanhos, campos desconhecidos recusados) e os códigos de status do contrato (`201`, `204`, `404`, `422`, `401` etc.).
- **Autorização por dono:** uma pessoa nunca lê, altera ou remove dado de outra. O recurso de outra pessoa responde `404`, igual ao inexistente.
- Banco relacional (PostgreSQL é o recomendado) com **chaves primárias e estrangeiras e restrições** (`NOT NULL`, `UNIQUE`, `CHECK` onde fizer sentido) e o esquema criado por **migrações versionadas** no repositório.
- Listagem de despesas **paginada**, com filtro por mês e por categoria. Escolha e crie ao menos um **índice** para essa listagem e justifique-o no README (de preferência mostrando o `EXPLAIN` antes e depois).
- Relatório mensal calculado em SQL (`JOIN` e `GROUP BY`), sem somar na aplicação.
- Formato único de erro, sem expor detalhes internos nem a pilha de erro.

**Segurança**

- SQL sempre parametrizado, nunca montado por concatenação.
- Segredos (chave da sessão, senha do banco) vindos de variáveis de ambiente, com um `.env.example` sem valores reais. Nenhum segredo no repositório.
- Cookie com `HttpOnly` e `SameSite`, e `Secure` em produção; o mesmo erro para e-mail inexistente e senha errada no login; origem do CORS restrita (se houver CORS).

**Tela**

- Páginas ou telas para entrar/cadastrar, listar despesas (com paginação e filtro de mês), criar, editar e remover, e ver o relatório mensal.
- Estados de carregamento e de erro tratados (o que a pessoa vê se a API falhar ou recusar os dados?). Texto da interface em português.
- Use o framework que preferir, ou HTML e JavaScript puros. Se usar JWT, não o guarde em `localStorage`.

**Testes**

- Testes automatizados da API, rodáveis com um único comando: regras de validação, o relatório mensal e os endpoints principais, incluindo casos de erro e de limite.
- Pelo menos um teste que prove a autorização por dono: a pessoa B pede a despesa da pessoa A e recebe `404`.

### Opcionais (só depois dos obrigatórios)

- Cache do relatório mensal com invalidação quando as despesas mudam.
- Exportar as despesas em CSV por uma fila, respondendo `202` e processando em segundo plano.
- Limite de tentativas de login, `docker-compose` para subir banco e API, integração contínua rodando os testes, teste ponta a ponta da tela.

## Como entregar

Envie a URL de um **repositório público no GitHub**. A análise lê o código do repositório; ele não é executado, portanto o que não estiver nos arquivos não conta. O repositório deve ter:

- um `README.md` que explique: o que é o projeto, **como rodar do zero** (pré-requisitos, variáveis de ambiente, migrações, API e tela), **como rodar os testes**, exemplos de chamadas à API, as decisões que você tomou e por quê (sessão ou JWT, modelo de dados, índice) e os limites conhecidos do que ficou de fora;
- o `.env.example`;
- o histórico de commits do trabalho, com mensagens que expliquem cada passo.

Antes de enviar, confirme que o repositório é público (abra-o em uma janela anônima) e que nenhum segredo foi commitado. A URL deve ter o formato `https://github.com/usuario/repositorio`.

Depois da análise você participa de uma entrevista em que defende as suas escolhas. Quem escreveu o código responde com facilidade. Por isso, escreva o que você entende e saiba explicar cada decisão.

## Como será avaliado

Cada um dos cinco critérios recebe uma nota **inteira de 0 a 5**. As descrições completas do que vale 0, 3 e 5 em cada critério estão na rubrica da trilha:

- **Arquitetura:** a organização do código e do modelo de dados, e a justificativa das decisões de escala.
- **Segurança:** senhas, sessão ou token, autorização por dono, injeção, segredos e configuração.
- **Qualidade de código:** legibilidade, consistência, tipos e tratamento de erros.
- **Testes:** o que é testado, os casos de erro e de limite, e a prova de que uma pessoa não acessa os dados de outra.
- **README:** se outra pessoa consegue rodar o projeto e entender suas decisões.

A entrevista foca em arquitetura, segurança e escala.
