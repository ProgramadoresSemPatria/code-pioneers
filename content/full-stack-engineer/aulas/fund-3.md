# Banco relacional e modelagem

## Objetivo

Ao final, você consegue modelar entidades e relacionamentos (um-para-muitos e muitos-para-muitos) com chaves e restrições, e escrever consultas com JOIN e transações.

## Explicação

Você começa a controlar suas tarefas em uma planilha. Cada linha tem a tarefa, o nome do projeto, o e-mail do dono e uma coluna "etiquetas" com valores como `urgente, leitura`. Funciona por uma semana. Depois você renomeia o projeto "Faculdade" e precisa editar quarenta linhas; alguém digita `ANA@exemplo.com` em uma e `ana@exemplo.com` em outra, e agora são duas pessoas; e descobrir quantas tarefas são "urgentes" exige quebrar texto separado por vírgula. Todos esses problemas têm a mesma raiz: **o mesmo fato está guardado em vários lugares**.

### Modelar é dar um lugar para cada fato

A modelagem relacional resolve isso com uma regra simples: **uma tabela por tipo de coisa, cada fato escrito uma vez, e as tabelas ligadas por chaves** (isso é a *normalização*). No exemplo, usuário, projeto, tarefa e etiqueta viram quatro tabelas. O nome do projeto fica em um único registro; renomear é um `UPDATE` de uma linha.

- **Chave primária (PK)** identifica cada linha de forma única (`id`).
- **Chave estrangeira (FK)** é uma coluna que aponta para a PK de outra tabela. O banco **recusa** uma FK que aponte para algo que não existe e decide o que fazer quando o registro apontado é apagado (`ON DELETE CASCADE` apaga os filhos junto).

### Os dois relacionamentos que você mais vai usar

**Um-para-muitos (1:N):** um usuário tem vários projetos, um projeto tem várias tarefas. A FK fica no lado "muitos": a tarefa guarda o `projeto_id`.

**Muitos-para-muitos (N:N):** uma tarefa pode ter várias etiquetas e uma etiqueta serve a várias tarefas. Nenhuma das duas tabelas comporta uma FK sozinha, então cria-se uma **tabela de junção** com duas FKs, e a chave primária composta (`tarefa_id`, `etiqueta_id`) impede etiquetar duas vezes a mesma tarefa. É a substituta correta da coluna "urgente, leitura".

### O banco como última linha de defesa

Restrições (`NOT NULL`, `UNIQUE`, `CHECK`, FK) fazem o banco garantir as regras **mesmo quando a aplicação tem um bug** ou duas requisições chegam ao mesmo tempo. Checar "o e-mail já existe?" só no código tem uma falha: duas requisições simultâneas passam pela checagem e cadastram o mesmo e-mail. Com `UNIQUE`, a segunda falha, sempre.

Duas escolhas de tipo que evitam dor de cabeça: guarde **dinheiro** como inteiro de centavos ou `numeric`, nunca como `float` (frações binárias não representam 0,10 exatamente); e guarde **instantes** como `timestamptz`. E lembre que `NULL` significa "ausente", e não zero ou texto vazio: um `prazo` nulo quer dizer "sem prazo".

### Juntando tabelas e protegendo operações

Para ler dados espalhados você usa **JOIN**. O `INNER JOIN` devolve só as linhas que têm correspondência nos dois lados; o `LEFT JOIN` mantém todas as linhas do lado esquerdo, mesmo sem correspondência (os campos do outro lado vêm `NULL`). Escolher o errado faz projetos sem tarefas simplesmente sumirem do relatório.

Quando uma operação tem vários passos que precisam andar juntos (criar o projeto **e** suas tarefas iniciais), use uma **transação**: ou todos os passos valem (`COMMIT`), ou nenhum (`ROLLBACK`). Se o servidor cair no meio, o banco desfaz o que estava pela metade.

Por fim, o esquema também muda com o tempo. Em projetos reais essas mudanças são escritas em arquivos de **migração** versionados junto do código, e não feitas à mão no banco.

## Exemplo

O esquema do gerenciador de tarefas em PostgreSQL, com dados de exemplo e as consultas citadas na explicação:

```sql
-- Modelo de um gerenciador de tarefas: usuário tem projetos, projeto tem tarefas,
-- tarefa pode ter várias etiquetas (e uma etiqueta serve a várias tarefas).

CREATE TABLE usuarios (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email     text NOT NULL UNIQUE CHECK (email = lower(email)), -- sem repetição e sempre em minúsculas (ANA@ e ana@ não viram duas pessoas)
  nome      text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projetos (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  nome       text NOT NULL,
  UNIQUE (usuario_id, nome)                  -- dois projetos com o mesmo nome só em donos diferentes
);

CREATE TABLE tarefas (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  projeto_id bigint NOT NULL REFERENCES projetos (id) ON DELETE CASCADE,
  titulo     text NOT NULL CHECK (length(titulo) BETWEEN 1 AND 120),
  concluida  boolean NOT NULL DEFAULT false,
  prazo      date,                           -- NULL = sem prazo (e isso é um significado real)
  criada_em  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE etiquetas (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  nome       text NOT NULL,
  UNIQUE (usuario_id, nome)
);

-- Tabela de junção do N:N. A chave primária composta impede etiquetar duas vezes a mesma tarefa.
CREATE TABLE tarefa_etiquetas (
  tarefa_id   bigint NOT NULL REFERENCES tarefas (id) ON DELETE CASCADE,
  etiqueta_id bigint NOT NULL REFERENCES etiquetas (id) ON DELETE CASCADE,
  PRIMARY KEY (tarefa_id, etiqueta_id)
);

-- Dados de exemplo
INSERT INTO usuarios (email, nome) VALUES ('ana@exemplo.com', 'Ana'), ('beto@exemplo.com', 'Beto');
INSERT INTO projetos (usuario_id, nome) VALUES (1, 'Faculdade'), (1, 'Casa'), (2, 'Trabalho');
INSERT INTO tarefas (projeto_id, titulo, concluida, prazo) VALUES
  (1, 'Ler capítulo 3', true,  '2026-12-10'),
  (1, 'Entregar trabalho', false, '2026-12-20'),
  (2, 'Pagar a conta de luz', false, NULL),
  (3, 'Revisar relatório', false, '2026-12-15');
INSERT INTO etiquetas (usuario_id, nome) VALUES (1, 'urgente'), (1, 'leitura');
INSERT INTO tarefa_etiquetas VALUES (2, 1), (1, 2), (3, 1);

-- 1) JOIN: as tarefas pendentes da Ana, com o nome do projeto.
SELECT p.nome AS projeto, t.titulo, t.prazo
FROM tarefas t
JOIN projetos p ON p.id = t.projeto_id
WHERE p.usuario_id = 1 AND NOT t.concluida
ORDER BY t.prazo NULLS LAST;

-- 2) LEFT JOIN + GROUP BY: quantas tarefas pendentes cada projeto tem (inclusive zero).
SELECT p.nome, count(t.id) FILTER (WHERE NOT t.concluida) AS pendentes
FROM projetos p
LEFT JOIN tarefas t ON t.projeto_id = p.id
WHERE p.usuario_id = 1
GROUP BY p.id, p.nome
ORDER BY p.nome;

-- 3) N:N: as tarefas e suas etiquetas.
SELECT t.titulo, coalesce(string_agg(e.nome, ', ' ORDER BY e.nome), '(sem etiqueta)') AS etiquetas
FROM tarefas t
LEFT JOIN tarefa_etiquetas te ON te.tarefa_id = t.id
LEFT JOIN etiquetas e ON e.id = te.etiqueta_id
WHERE t.projeto_id IN (1, 2)
GROUP BY t.id, t.titulo
ORDER BY t.id;

-- 4) Transação: ou o projeto e as duas tarefas iniciais entram, ou nada entra.
BEGIN;
  WITH novo AS (
    INSERT INTO projetos (usuario_id, nome) VALUES (1, 'Viagem') RETURNING id
  )
  INSERT INTO tarefas (projeto_id, titulo)
  SELECT novo.id, t FROM novo, unnest(ARRAY['Comprar passagem', 'Reservar hotel']) AS t;
COMMIT;

-- 5) O banco recusa o que as regras proíbem (cada linha abaixo falha de propósito):
-- INSERT INTO tarefas (projeto_id, titulo) VALUES (999, 'sem projeto');   -- viola a chave estrangeira
-- INSERT INTO tarefas (projeto_id, titulo) VALUES (1, '');                -- viola o CHECK do título
-- INSERT INTO usuarios (email, nome) VALUES ('ana@exemplo.com', 'Outra'); -- viola o UNIQUE do e-mail
```

Para rodar, tenha um PostgreSQL (por exemplo, `docker run --name pg -e POSTGRES_PASSWORD=senha -p 5432:5432 -d postgres`) e execute o arquivo:

```bash
docker exec -i pg psql -U postgres < modelagem.sql
```

Descomente, uma de cada vez, as três linhas do passo 5 e veja o banco recusar cada violação com uma mensagem clara.

## Armadilhas comuns

- **Guardar uma lista dentro de uma coluna** (`"urgente,leitura"`). Acontece por parecer mais rápido que criar outra tabela. Depois, filtrar, contar e renomear viram manipulação de texto sem garantia nenhuma. Use a tabela de junção.
- **Dispensar chaves estrangeiras e restrições porque "a aplicação valida".** Acontece por achar que as FKs atrapalham. Um bug, um script avulso ou duas requisições simultâneas deixam dados órfãos e duplicados que ninguém percebe até o relatório sair errado.
- **Usar `float` para dinheiro.** Somas como 0,1 + 0,2 não dão exatamente 0,3. Use inteiro de centavos ou `numeric`.
- **Operação de vários passos sem transação.** O pagamento é registrado e o pedido não chega a ser criado porque o servidor caiu no meio. Agrupe os passos em `BEGIN ... COMMIT`.
- **`INNER JOIN` onde o certo seria `LEFT JOIN`.** Acontece quando se quer "todos os projetos, com a contagem de tarefas" e os projetos vazios desaparecem. Pergunte-se: "se não houver correspondência, a linha do lado esquerdo deve aparecer?".

## Explique com suas palavras

Na sua planilha de tarefas, a coluna "etiquetas" guarda valores como `urgente, leitura`. Por que isso vira um problema quando o app cresce, como o modelo relacional resolve, e que consulta ficaria difícil ou errada com a planilha mas simples com as tabelas?

## Resumo para a IA

- Normalizar é guardar cada fato em um só lugar (uma tabela por tipo de coisa) e ligar as tabelas por chaves, evitando repetição e inconsistência nas atualizações.
- A chave primária identifica a linha; a chave estrangeira aponta para a chave primária de outra tabela e o banco impede referências a registros que não existem.
- Um-para-muitos usa a chave estrangeira no lado "muitos"; muitos-para-muitos usa uma tabela de junção com duas chaves estrangeiras e chave primária composta.
- Uma lista dentro de uma coluna (`urgente, leitura`) quebra porque não dá para filtrar ou contar com confiabilidade, o banco não valida cada valor, e renomear uma etiqueta exige editar texto em várias linhas; a tabela de junção resolve tudo isso (por exemplo, listar as tarefas "urgentes" vira um JOIN simples).
- As restrições (`NOT NULL`, `UNIQUE`, `CHECK`, chave estrangeira) fazem o banco garantir as regras mesmo com bugs na aplicação ou requisições concorrentes.
- `INNER JOIN` traz só o que tem correspondência dos dois lados; `LEFT JOIN` mantém as linhas do lado esquerdo mesmo sem correspondência.
- Transação agrupa operações para que todas valham ou nenhuma valha (atomicidade), e deve ser usada quando vários passos precisam ficar consistentes.
- Dinheiro se guarda como inteiro de centavos ou `numeric`, nunca como `float`.
