# HTTP e REST na prática

## Objetivo

Ao final, você consegue desenhar e implementar uma API REST pequena, escolhendo o método, o código de status e o formato de erro certos para cada situação.

## Explicação

Você abre o app de tarefas no celular e marca "Entregar trabalho" como concluída. Por baixo, o app mandou uma mensagem de texto para um servidor e recebeu outra de volta. Essa conversa é o HTTP, e entender as duas mensagens resolve metade do trabalho de quem constrói APIs.

### A conversa: requisição e resposta

Toda interação é uma **requisição** (enviada pelo cliente) seguida de uma **resposta** (devolvida pelo servidor). A requisição tem um **método** (o que você quer fazer), um **caminho** (sobre qual coisa), **cabeçalhos** (metadados, como o formato do corpo ou o cookie de sessão) e, às vezes, um **corpo** com os dados. A resposta traz um **código de status** (como foi), cabeçalhos e, às vezes, um corpo.

O HTTP não tem memória: cada requisição precisa carregar tudo de que o servidor precisa para atendê-la. É por isso que existem cookies e tokens, que vamos ver na próxima aula.

### REST: pensar em recursos

REST é um estilo de desenhar APIs em cima do HTTP. A ideia central é separar *sobre o que* se fala de *o que fazer com isso*:

- O **caminho** identifica um **recurso** e é sempre um substantivo: `/tarefas` é a coleção, `/tarefas/5` é uma tarefa.
- O **método** diz a ação.

| Método | Para quê | Seguro | Idempotente |
|---|---|---|---|
| `GET` | ler | sim | sim |
| `POST` | criar | não | não |
| `PUT` | substituir o recurso inteiro | não | sim |
| `PATCH` | alterar só alguns campos | não | depende |
| `DELETE` | remover | não | sim |

"Seguro" quer dizer que a chamada não altera nada no servidor. "Idempotente" quer dizer que repetir a chamada deixa o servidor no mesmo estado final que fazê-la uma vez. Isso importa porque redes falham: o celular perde o sinal logo depois de enviar, não sabe se deu certo e reenvia. Repetir `DELETE /tarefas/5` não causa problema, a tarefa continua apagada. Repetir `POST /tarefas` cria duas tarefas iguais. O `PATCH` não é idempotente por definição, mas é quando você manda o valor final (`{ "concluida": true }`); um `PATCH` que dissesse "some 1 ao contador" não seria.

### Status: o servidor diz como foi

Os códigos se agrupam por família: **2xx** deu certo, **4xx** o erro está na requisição (o cliente precisa corrigir algo) e **5xx** o erro é do servidor. Os que você mais vai usar:

| Código | Quando |
|---|---|
| `200` | deu certo e há corpo na resposta |
| `201` | criou algo (envie o endereço do novo recurso no cabeçalho `Location`) |
| `204` | deu certo e não há nada a devolver (típico do `DELETE`) |
| `400` | a requisição está malformada (JSON quebrado) |
| `401` | você não se identificou (ou a identificação não vale) |
| `403` | você se identificou, mas não tem permissão |
| `404` | o recurso não existe |
| `409` | conflito com o estado atual (e-mail já cadastrado) |
| `422` | o JSON é válido, mas os dados não passam na validação |
| `500` | falha inesperada do servidor |

Duas confusões clássicas: `401` é "quem é você?" e `403` é "eu sei quem você é, e a resposta é não". E `400` contra `422`: muitas equipes usam só `400` para os dois casos. O importante é o time escolher um padrão e mantê-lo.

### Erros previsíveis e entrada validada

Use sempre o mesmo formato de erro, por exemplo `{ "erro": { "codigo": "NAO_ENCONTRADA", "mensagem": "..." } }`. O código é para o programa decidir o que fazer, a mensagem é para a pessoa ler. Nunca devolva a pilha de erro (stack trace) ou detalhes internos.

E desconfie de tudo que chega pela rede. Valide tipo, tamanho e campos **na borda**, antes de usar o dado, e recuse campos desconhecidos em vez de ignorá-los. Se a API aceitasse qualquer campo e o repassasse ao banco, alguém poderia enviar `"admin": true` junto com o cadastro. O exemplo abaixo usa a biblioteca Zod para isso.

## Exemplo

Uma API de tarefas completa, guardando os dados em memória (o banco entra na aula 3). Cada decisão de método e status está comentada:

```ts
import express from 'express';
import { z } from 'zod';

type Tarefa = { id: number; titulo: string; concluida: boolean };

// Contrato de entrada: o que não está aqui é recusado (strictObject), em vez de ignorado em silêncio.
const novaTarefa = z.strictObject({ titulo: z.string().trim().min(1).max(120) });
const edicao = z
  .strictObject({
    titulo: z.string().trim().min(1).max(120).optional(),
    concluida: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'envie ao menos um campo' });

// Todo erro tem o mesmo formato, para o cliente tratar num lugar só.
const erro = (codigo: string, mensagem: string) => ({ erro: { codigo, mensagem } });

export function criarApp() {
  const app = express();
  app.use(express.json());

  const tarefas = new Map<number, Tarefa>();
  let proximoId = 1;

  // GET: só lê. Seguro e idempotente: repetir não muda nada no servidor.
  app.get('/tarefas', (_req, res) => {
    res.json([...tarefas.values()]);
  });

  // POST: cria. Não é idempotente: cada chamada cria uma tarefa nova.
  app.post('/tarefas', (req, res) => {
    const entrada = novaTarefa.safeParse(req.body);
    if (!entrada.success) {
      // 422: o JSON chegou bem formado, mas os dados não fazem sentido.
      res.status(422).json(erro('DADOS_INVALIDOS', 'Informe um título de 1 a 120 caracteres.'));
      return;
    }
    const tarefa: Tarefa = { id: proximoId++, titulo: entrada.data.titulo, concluida: false };
    tarefas.set(tarefa.id, tarefa);
    // 201 Created + Location apontando para o recurso novo.
    res.status(201).location(`/tarefas/${tarefa.id}`).json(tarefa);
  });

  app.get('/tarefas/:id', (req, res) => {
    const tarefa = tarefas.get(Number(req.params.id));
    if (!tarefa) {
      res.status(404).json(erro('NAO_ENCONTRADA', 'Tarefa não encontrada.'));
      return;
    }
    res.json(tarefa);
  });

  // PATCH: muda só os campos enviados.
  app.patch('/tarefas/:id', (req, res) => {
    const tarefa = tarefas.get(Number(req.params.id));
    if (!tarefa) {
      res.status(404).json(erro('NAO_ENCONTRADA', 'Tarefa não encontrada.'));
      return;
    }
    const entrada = edicao.safeParse(req.body);
    if (!entrada.success) {
      res.status(422).json(erro('DADOS_INVALIDOS', 'Envie titulo (texto) e/ou concluida (booleano).'));
      return;
    }
    Object.assign(tarefa, entrada.data);
    res.json(tarefa);
  });

  // DELETE: idempotente quanto ao estado final (a tarefa não existe depois),
  // mesmo que a segunda chamada responda 404.
  app.delete('/tarefas/:id', (req, res) => {
    const existia = tarefas.delete(Number(req.params.id));
    if (!existia) {
      res.status(404).json(erro('NAO_ENCONTRADA', 'Tarefa não encontrada.'));
      return;
    }
    res.status(204).end(); // 204: deu certo e não há corpo para devolver
  });

  // JSON malformado (chave sem fechar, por exemplo) cai aqui: 400, diferente do 422 acima.
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json(erro('JSON_INVALIDO', 'O corpo da requisição não é um JSON válido.'));
      return;
    }
    res.status(500).json(erro('ERRO_INTERNO', 'Erro interno. Tente novamente.'));
  });

  return app;
}
```

Um arquivo à parte sobe o servidor:

```ts
import { criarApp } from './tarefas.ts';

criarApp().listen(3000, () => console.log('API em http://localhost:3000'));
```

Para rodar, tenha o Node.js 22.18 ou mais novo (ele executa TypeScript direto) e instale as dependências com `npm install express zod`. Depois, `node servidor.ts` e, em outro terminal:

```bash
# cria: responde 201 e o cabeçalho Location
curl -i -X POST localhost:3000/tarefas -H 'content-type: application/json' -d '{"titulo":"Estudar HTTP"}'

# título vazio: 422 com o formato de erro padrão
curl -i -X POST localhost:3000/tarefas -H 'content-type: application/json' -d '{"titulo":""}'

# marca como concluída: repetir este comando deixa o mesmo resultado (idempotente)
curl -i -X PATCH localhost:3000/tarefas/1 -H 'content-type: application/json' -d '{"concluida":true}'

# remove: 204 na primeira vez, 404 na segunda (o estado final é o mesmo)
curl -i -X DELETE localhost:3000/tarefas/1
```

## Armadilhas comuns

- **Verbo na URL** (`/criarTarefa`, `/tarefas/5/apagar`). Acontece porque pensamos em funções do código, não em recursos. Prefira um substantivo no caminho e deixe o método dizer a ação: `POST /tarefas`, `DELETE /tarefas/5`.
- **Responder `200` para tudo e colocar o erro no corpo.** Parece simples, mas o cliente, o navegador e as ferramentas de monitoramento só olham o status e concluem que deu certo. Use o status que descreve o resultado.
- **Confundir `401` com `403`.** Quem devolve `403` para "não logado" faz o front-end mandar o usuário para uma tela de "sem permissão" em vez da tela de login. `401` é "faça login", `403` é "você não pode".
- **Aceitar o corpo sem validar.** É a porta para dados quebrados e para ataques como enviar campos que não deveriam ser editáveis (`admin`, `preco`, `dono`). Valide com um schema e recuse o que não está nele.
- **Devolver o erro interno ao cliente.** Mensagens do banco ou a pilha de erro ensinam a um atacante como seu sistema é por dentro. Registre o detalhe no log do servidor e responda `500` com uma mensagem genérica.

## Explique com suas palavras

Um colega propõe marcar uma tarefa como concluída com `POST /tarefas/5/concluir`, "porque é mais claro". Como você modelaria essa operação, qual método e qual status usaria, e o que acontece em cada desenho se o celular reenviar a requisição por causa de uma falha de rede?

## Resumo para a IA

- REST organiza a API em torno de recursos: o caminho é um substantivo (`/tarefas/5`) e o método HTTP diz a ação, sem verbo na URL.
- `GET` lê sem alterar nada, `POST` cria e não é idempotente, `PUT` e `PATCH` alteram e `DELETE` remove.
- Idempotente significa que repetir a requisição deixa o servidor no mesmo estado final que uma única vez; `GET`, `PUT` e `DELETE` são, `POST` não, e `PATCH` só é quando envia o valor final.
- Melhor modelagem para concluir uma tarefa: `PATCH /tarefas/5` com `{ "concluida": true }`, respondendo `200` com a tarefa atualizada. Se o cliente reenviar, o resultado é o mesmo, ao contrário de um `POST` de ação, que pode repetir o efeito.
- Os status devem descrever o resultado: `201` com `Location` ao criar, `204` sem corpo, `404` para recurso inexistente, `400` para JSON malformado, `422` para dados inválidos, `401` para quem não se identificou, `403` para quem não tem permissão e `409` para conflito.
- Não se deve responder `200` com o erro no corpo, e os erros devem ter um formato único e sem detalhes internos.
- Toda entrada deve ser validada na borda, recusando campos desconhecidos, em vez de confiar no que o cliente envia.
- O HTTP não guarda memória entre requisições: cada uma leva o que o servidor precisa para atendê-la.
