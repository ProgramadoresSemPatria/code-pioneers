## Objetivo

Ao final, você consegue escrever checagens de qualidade de dados (nulos, unicidade, faixa e integridade referencial) como consultas que devolvem as linhas problemáticas, e decidir quais devem bloquear uma carga e quais apenas avisar.

## Explicação

Na segunda-feira, o painel da Lume Mercado mostra R$ 41 mil de faturamento da semana. O financeiro, olhando o sistema de pagamentos, diz R$ 38 mil. Ninguém errou a conta: o arquivo de pedidos foi carregado duas vezes na sexta, e um pedido veio com preço negativo por causa de um estorno mal registrado. O painel estava "funcionando", sem erro algum, mostrando um número errado, e a diretoria já tinha tomado decisões com ele. **Qualidade de dados** é o conjunto de práticas que impede que isso aconteça em silêncio.

O primeiro passo é dar nome ao que pode estar errado. Cinco dimensões cobrem quase tudo. **Completude**: os campos obrigatórios estão preenchidos? **Unicidade**: cada coisa aparece uma vez só (um pedido não repetido)? **Validade**: o valor tem formato e faixa possíveis (quantidade maior que zero, e-mail com `@`, data que não está no futuro)? **Consistência** ou **integridade referencial**: as referências existem (todo item aponta para um produto que está no catálogo)? **Atualidade** (frescor): os dados são recentes o bastante? Esta última volta na aula de observabilidade; as outras quatro você consegue testar já.

O segundo passo é transformar cada regra numa **checagem executável**. Um jeito prático e que funciona em qualquer ferramenta é escrever a checagem como uma consulta que devolve as **linhas que violam a regra**. Se não volta nenhuma linha, a checagem passou. Se voltam, você já tem a lista do que investigar, em vez de só um "falhou". Ferramentas como os testes do dbt ou o Great Expectations oferecem esse mesmo conceito com sintaxe própria, mas a ideia não depende delas: uma regra, uma consulta, zero linhas esperadas.

O terceiro passo é decidir **o que acontece quando a checagem falha**, e aqui está o que separa uma checagem útil de uma decorativa. Dê a cada regra uma **severidade**. Uma regra **bloqueante** interrompe a carga, porque deixar passar causa dano (unicidade da chave, preço negativo). Uma regra de **alerta** deixa a carga seguir, mas registra e avisa alguém (cidade vazia em 3% das linhas). Sem severidade, o time acaba escolhendo entre dois extremos ruins: parar tudo por qualquer coisa, ou ignorar todos os avisos.

Um quarto ponto é **onde** checar. A prática mais segura é validar **antes** de misturar o dado novo com o que já está no banco, numa área de passagem chamada **staging**: você carrega o arquivo cru nela, roda as checagens e só então promove o que passou. Assim o dado ruim nunca contamina as tabelas que os relatórios leem. As linhas reprovadas não devem ser jogadas fora: guarde-as com o motivo, para alguém corrigir na origem. Descartar em silêncio é só uma forma elegante de esconder o problema.

Há uma pegadinha de SQL que vale conhecer, porque ela faz a checagem de integridade **passar quando deveria falhar**. A forma intuitiva de achar itens com produto inexistente é `WHERE sku NOT IN (SELECT sku FROM produtos)`. Se a lista de dentro tiver um único `NULL`, o `NOT IN` nunca é verdadeiro para nenhuma linha, e a consulta devolve zero linhas, ou seja, "tudo certo". As formas seguras são `NOT EXISTS` ou um `LEFT JOIN` filtrando pelo lado vazio. O exemplo abaixo mostra as duas coisas: as checagens e a armadilha.

Por fim, lembre que checagem de **contagem de linhas** é o mínimo, não o suficiente. Um arquivo com o número certo de linhas pode ter todas as quantidades zeradas. Teste o conteúdo.

## Exemplo

Uma área de staging recebendo pedidos de um arquivo, e a lista de checagens com severidade, rodada por um pequeno programa em Python. O programa termina com código diferente de zero quando uma regra bloqueante falha, que é o que faz um agendador marcar a execução como falha.

```sql
CREATE TABLE produtos (sku text PRIMARY KEY, categoria text NOT NULL);
INSERT INTO produtos VALUES ('CAN-001', 'casa'), ('FON-010', 'eletro'), ('LUM-005', 'casa');

-- Staging: tudo como veio do arquivo, sem constraints, para o dado ruim poder entrar e ser examinado.
CREATE TABLE stg_itens (
  pedido_id      integer,
  item_seq       integer,
  sku            text,
  quantidade     integer,
  preco_unitario numeric(10,2),
  email_cliente  text
);
INSERT INTO stg_itens VALUES
  (2001, 1, 'CAN-001',  2,  39.90, 'ana@example.com'),
  (2001, 2, 'FON-010',  1, 129.00, 'ana@example.com'),
  (2002, 1, 'LUM-005',  1,  89.90, NULL),                 -- e-mail ausente (nulo)
  (2002, 1, 'LUM-005',  1,  89.90, NULL),                 -- repetida: mesma chave (pedido_id, item_seq)
  (2003, 1, 'XXX-999',  1,  10.00, 'bruno@example.com'),  -- sku que não existe no catálogo
  (2004, 1, 'CAN-001', -1,  39.90, 'bruno@example.com');  -- quantidade negativa

-- A armadilha do NOT IN: um NULL na lista de dentro faz a checagem "passar" quando deveria falhar.
SELECT count(*) AS orfaos_com_not_in
FROM stg_itens
WHERE sku NOT IN (SELECT sku FROM (SELECT sku FROM produtos UNION ALL SELECT NULL) p);
-- devolve 0, embora exista um sku órfão (XXX-999)

-- A forma segura: NOT EXISTS (ou LEFT JOIN ... WHERE p.sku IS NULL).
SELECT s.pedido_id, s.item_seq, s.sku
FROM stg_itens s
WHERE NOT EXISTS (SELECT 1 FROM produtos p WHERE p.sku = s.sku);
```

```python
import os
import sys
import psycopg

# Cada checagem é uma consulta que devolve as LINHAS que violam a regra: zero linhas = passou.
# "bloqueia" interrompe a carga; "alerta" deixa seguir, mas fica registrado.
CHECAGENS = [
    ("chave_unica", "bloqueia",
     "SELECT pedido_id, item_seq, count(*) FROM stg_itens GROUP BY 1, 2 HAVING count(*) > 1"),
    ("quantidade_positiva", "bloqueia",
     "SELECT pedido_id, item_seq, quantidade FROM stg_itens WHERE quantidade <= 0"),
    ("sku_existe_no_catalogo", "bloqueia",
     "SELECT s.pedido_id, s.item_seq, s.sku FROM stg_itens s "
     "WHERE NOT EXISTS (SELECT 1 FROM produtos p WHERE p.sku = s.sku)"),
    ("email_preenchido", "alerta",
     "SELECT pedido_id, item_seq FROM stg_itens WHERE email_cliente IS NULL OR btrim(email_cliente) = ''"),
]


def rodar_checagens(conn) -> bool:
    """Roda todas as checagens e devolve False se alguma regra bloqueante falhou."""
    ok = True
    for nome, severidade, sql in CHECAGENS:
        violacoes = conn.execute(sql).fetchall()
        status = "ok" if not violacoes else f"FALHOU ({len(violacoes)} linha(s))"
        print(f"[{severidade}] {nome}: {status}")
        # Mostra só as chaves das linhas, nunca o registro inteiro: dado pessoal não vai para o log.
        for v in violacoes[:3]:
            print("    ", v)
        if violacoes and severidade == "bloqueia":
            ok = False
    return ok


with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
    if not rodar_checagens(conn):
        print("carga bloqueada: corrija a origem antes de promover o staging")
        sys.exit(1)
```

O programa imprime a falha das três regras bloqueantes (a chave repetida, a quantidade negativa e o SKU órfão), avisa do e-mail ausente e termina com código 1. Repare que o aviso mostra as chaves das linhas e não o conteúdo delas.

## Armadilhas comuns

- **Conferir só a contagem de linhas.** Acontece porque é a checagem mais fácil de escrever. Um arquivo com o número certo de linhas pode ter preços zerados ou datas trocadas. Como evitar: além do volume, teste completude, unicidade, faixa e integridade do conteúdo.
- **Não perceber nulos disfarçados.** Acontece quando o dado chega como string vazia, espaços ou o texto `"NULL"`/`"N/A"`, e `IS NULL` não os pega. Como evitar: normalize esses valores para `NULL` na entrada (ou teste `btrim(coluna) = ''` e os marcadores conhecidos) antes de checar a completude.
- **Checagem de integridade com `NOT IN`.** Acontece por ser a forma mais intuitiva de escrever "não está no catálogo". Um único `NULL` na lista faz a consulta devolver zero linhas e a checagem passar. Como evitar: use `NOT EXISTS` ou `LEFT JOIN ... WHERE lado_direito IS NULL`.
- **Checagem que só avisa e ninguém lê.** Acontece quando toda regra é "alerta" para não travar a carga. Em pouco tempo ninguém olha mais o aviso. Como evitar: classifique cada regra como bloqueante ou de alerta, com um responsável, e deixe a execução falhar de verdade (código de saída diferente de zero) quando uma regra bloqueante é violada.
- **Descartar em silêncio a linha ruim.** Acontece ao "limpar" o dado com um filtro que só remove o que não presta. O dado some sem que ninguém saiba quantas linhas foram embora nem por quê. Como evitar: guarde as linhas reprovadas com o motivo e informe a contagem no relatório da execução.

## Explique com suas palavras

Explique o que é a validade, a unicidade e a integridade referencial de um dado, dando um exemplo de cada na base de pedidos da Lume. Depois diga como você transformaria essas regras em checagens que podem bloquear uma carga, e por que nem toda regra deveria bloquear.

## Resumo para a IA

- Qualidade de dados se descreve por dimensões: completude (campos obrigatórios preenchidos), unicidade (sem repetição indevida), validade (formato e faixa possíveis), consistência/integridade referencial (as referências existem) e atualidade (frescor).
- Cada regra vira uma checagem executável; um padrão prático é uma consulta que devolve as linhas que violam a regra, e zero linhas significa que passou.
- Cada checagem precisa de uma severidade: regras bloqueantes interrompem a carga e regras de alerta deixam seguir, mas registram e avisam alguém.
- Para a execução falhar de verdade, o programa de checagem termina com código de saída diferente de zero quando uma regra bloqueante é violada.
- Validar antes de misturar com o que já está no banco (numa área de staging) impede que o dado ruim contamine as tabelas lidas pelos relatórios.
- Linhas reprovadas devem ser guardadas com o motivo e contadas no relatório, nunca descartadas em silêncio.
- `NOT IN` com um `NULL` na lista faz a checagem de integridade devolver zero linhas e passar indevidamente; a forma segura é `NOT EXISTS` ou `LEFT JOIN` filtrando o lado vazio.
- Conferir só a contagem de linhas é insuficiente, e valores como string vazia, espaços ou "N/A" são nulos disfarçados que precisam ser normalizados antes de checar a completude.
