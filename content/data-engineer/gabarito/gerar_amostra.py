#!/usr/bin/env python3
"""Gera as amostras sintéticas do desafio Data Engineer (Lume Mercado) e o gabarito de correção.

    python content/data-engineer/gabarito/gerar_amostra.py

Escreve ../amostras/pedidos_sujos.csv, ../amostras/produtos.csv e GABARITO.md (nesta pasta).
Só biblioteca padrão. A saída é reprodutível byte a byte: o gerador usa apenas `random.random()`
(Mersenne Twister, estável entre versões do Python) e nunca lê o relógio.

Tudo é inventado: nomes, e-mails (example.com/example.org), telefones com DDD "00" e documentos
iniciados em 000.000. com dígito verificador inválido (nunca um CPF válido). Nenhum dado real.
"""
import csv
import hashlib
import random
import re
import unicodedata
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

SEED = 27
AQUI = Path(__file__).resolve().parent
AMOSTRAS = AQUI.parent / "amostras"
DATA_EXTRACAO = date(2026, 12, 1)      # "hoje" do desafio; datas depois dela são futuras
N_ITENS = 1400                          # linhas de itens antes das duplicatas

COLUNAS = [
    "pedido_id", "item_seq", "data_pedido", "cliente_nome", "cliente_email", "cliente_telefone",
    "cliente_documento", "cidade", "sku", "categoria", "quantidade", "preco_unitario", "status", "observacao",
]

# Quantas linhas de cada tipo (as defeituosas nunca se sobrepõem: cada linha tem no máximo um defeito que a rejeita).
DEFEITOS = [
    ("quantidade_ausente_ou_texto", 14),
    ("quantidade_negativa", 9),
    ("quantidade_zero", 5),
    ("preco_negativo", 5),
    ("preco_zero", 2),
    ("preco_nao_numerico", 3),
    ("data_impossivel_ou_ilegivel", 12),
    ("data_no_futuro", 11),
    ("email_invalido", 18),
    ("sku_orfao", 15),
    ("chave_vazia", 6),
    ("colunas_a_mais", 3),
    ("colunas_a_menos", 4),
]
N_DUP_EXATA, N_DUP_QUASE, N_DUP_CONFLITO = 37, 21, 8

# ---------------------------------------------------------------- aleatoriedade estável
_rng = random.Random(SEED)


def rint(a: int, b: int) -> int:
    """Inteiro em [a, b], usando só random() (estável entre versões)."""
    return a + int(_rng.random() * (b - a + 1))


def chance(p: float) -> bool:
    return _rng.random() < p


def pick(seq):
    return seq[rint(0, len(seq) - 1)]


def weighted(pairs):
    x, acc = _rng.random(), 0.0
    for valor, peso in pairs:
        acc += peso
        if x < acc:
            return valor
    return pairs[-1][0]


def shuffle(lista):
    for i in range(len(lista) - 1, 0, -1):
        j = rint(0, i)
        lista[i], lista[j] = lista[j], lista[i]


# ---------------------------------------------------------------- catálogo e clientes
CATALOGO = [
    ("CAN", "Caneca esmaltada", "casa", 3990), ("LUM", "Luminária de mesa", "casa", 8990),
    ("ALM", "Almofada xadrez", "casa", 5490), ("TOA", "Jogo de toalhas", "casa", 12990),
    ("VAS", "Vaso de cerâmica", "casa", 6990), ("PAN", "Panela antiaderente", "casa", 15990),
    ("REL", "Relógio de parede", "casa", 7490), ("TAP", "Tapete de sala", "casa", 29990),
    ("FON", "Fone de ouvido", "eletro", 12900), ("CAR", "Carregador USB", "eletro", 4900),
    ("CAF", "Cafeteira elétrica", "eletro", 21990), ("LIQ", "Liquidificador", "eletro", 18990),
    ("NOT", "Notebook", "eletro", 289900), ("GEL", "Geladeira", "eletro", 349990),
    ("VEN", "Ventilador de mesa", "eletro", 17990), ("MON", "Monitor 24 polegadas", "eletro", 79990),
    ("CAM", "Camiseta básica", "moda", 5990), ("JAQ", "Jaqueta corta-vento", "moda", 24990),
    ("TEN", "Tênis casual", "moda", 19990), ("BON", "Boné liso", "moda", 4490),
    ("MEI", "Meias (pacote com 3)", "moda", 2990), ("BSA", "Bolsa transversal", "moda", 13990),
    ("CIN", "Cinto de couro", "moda", 6990), ("MOC", "Mochila", "moda", 15990),
    ("BOA", "Bola de futebol", "esporte", 8990), ("HAL", "Halteres de 2 kg", "esporte", 7990),
    ("TAN", "Tapete de yoga", "esporte", 9990), ("GAR", "Garrafa térmica", "esporte", 5990),
    ("COR", "Corda de pular", "esporte", 2490), ("BIC", "Bicicleta ergométrica", "esporte", 159990),
    ("LUV", "Luvas de treino", "esporte", 4990), ("FAI", "Faixas elásticas", "esporte", 3990),
    ("CAD", "Caderno de 200 folhas", "papelaria", 2990), ("CNE", "Canetas (pacote com 10)", "papelaria", 1990),
    ("MAR", "Marca-texto", "papelaria", 1490), ("AGE", "Agenda 2027", "papelaria", 4490),
    ("PAS", "Pasta de arquivo", "papelaria", 1990), ("PLA", "Planner semanal", "papelaria", 3490),
    ("PRA", "Prancheta", "papelaria", 2290), ("POS", "Post-it colorido", "papelaria", 1290),
]
PRODUTOS = [
    {"sku": f"{p}-{101 + k}", "nome": n, "categoria": c, "centavos": cents}
    for k, (p, n, c, cents) in enumerate(CATALOGO)
]
SKUS = {p["sku"] for p in PRODUTOS}

PRIMEIROS = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio", "Gabriela", "Hugo", "Isabela", "João",
             "Kátia", "Lucas", "Marina", "Nuno", "Olívia", "Paulo", "Rafael", "Sofia", "Tiago", "Vitor"]
SOBRENOMES = ["Almeida", "Barros", "Cardoso", "Duarte", "Esteves", "Fontes", "Guedes", "Horta", "Ibarra",
              "Junqueira", "Lacerda", "Moura", "Nogueira", "Ortega", "Prado", "Quintela", "Rangel", "Siqueira"]
CIDADES = ["Recife", "Curitiba", "Belo Horizonte", "Porto Alegre", "Salvador", "Fortaleza"]
OBSERVACOES = [
    "Presente", "Entregar após as 18h", 'Cliente pediu "embalagem de presente"',
    "Portão azul; tocar o interfone", "Entregar no portão\nLigar antes de chegar",
]
STATUS = [("pago", 0.55), ("enviado", 0.30), ("pendente", 0.10), ("cancelado", 0.05)]
NULOS_DISFARCADOS = ["", "N/A", "-", "NULL"]


def sem_acento(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")


def cpf_valido(documento: str) -> bool:
    """True se os 11 dígitos formam um CPF com dígitos verificadores corretos."""
    d = re.sub(r"\D", "", documento)
    if len(d) != 11 or d == d[0] * 11:
        return False
    for n in (9, 10):
        dv = sum(int(d[k]) * (n + 1 - k) for k in range(n)) * 10 % 11 % 10
        if dv != int(d[n]):
            return False
    return True


def documento_ficticio(i: int) -> str:
    """Documento 000.000.iii-DD com dígito verificador sempre errado: nunca é um CPF válido."""
    base = f"000.000.{i:03d}"
    for dv in ("00", "01"):          # cada base tem um único DV válido; se "00" for o válido, "01" não é
        documento = f"{base}-{dv}"
        if not cpf_valido(documento):
            return documento
    raise AssertionError(base)


def montar_clientes(n: int):
    clientes = []
    for i in range(1, n + 1):
        nome = f"{pick(PRIMEIROS)} {pick(SOBRENOMES)}"
        slug = re.sub(r"[^a-z]+", ".", sem_acento(nome).lower()).strip(".")
        clientes.append({
            "nome": nome,
            "email": f"{slug}.{i}@{'example.com' if i % 2 else 'example.org'}",
            "telefone": f"(00) 90000-{i:04d}",          # DDD "00" não existe: telefone fictício
            "documento": documento_ficticio(i),         # prefixo 000.000. e DV inválido: documento fictício
            "cidade": pick(CIDADES),
        })
    return clientes


# ---------------------------------------------------------------- formatação suja de cada campo
def fmt_data(d: date, forcar: str | None = None) -> str:
    estilo = forcar or weighted([("iso", 0.55), ("br", 0.30), ("traco", 0.15)])
    return {"iso": d.strftime("%Y-%m-%d"), "br": d.strftime("%d/%m/%Y"), "traco": d.strftime("%d-%m-%Y")}[estilo]


def fmt_preco(centavos: int, estilo: str | None = None) -> str:
    reais, cents = divmod(centavos, 100)
    ponto, virgula = f"{reais}.{cents:02d}", f"{reais},{cents:02d}"
    milhar = f"{reais:,}".replace(",", ".") + f",{cents:02d}"
    estilo = estilo or weighted([("ponto", 0.45), ("virgula", 0.30), ("milhar", 0.15), ("rs", 0.10)])
    if estilo == "milhar" and reais < 1000:
        estilo = "virgula"
    if estilo == "rs":
        return "R$ " + (milhar if reais >= 1000 else virgula)
    return {"ponto": ponto, "virgula": virgula, "milhar": milhar}[estilo]


def pad(texto: str) -> str:
    return pick([" ", "  "]) + texto if chance(0.5) else texto + pick([" ", "  "])


def sujar_caixa(texto: str) -> str:
    return pick([texto.upper(), texto.lower(), texto.title()])


# ---------------------------------------------------------------- monta uma linha de item
def montar_linha(pedido, item_seq, produto, cliente, quantidade):
    preco = produto["centavos"] if not chance(0.2) else produto["centavos"] * 9 // 10  # 20%: promoção de 10%
    canon = {
        "pedido_id": str(pedido["id"]), "item_seq": str(item_seq), "data": pedido["data"], "nome": cliente["nome"],
        "email": cliente["email"], "telefone": cliente["telefone"], "documento": cliente["documento"],
        "cidade": cliente["cidade"], "sku": produto["sku"], "categoria": produto["categoria"],
        "quantidade": quantidade, "preco": preco, "status": pedido["status"],
    }
    nome = sujar_caixa(cliente["nome"]) if chance(0.12) else cliente["nome"]
    email = cliente["email"]
    if chance(0.05):
        email = ""                                   # e-mail ausente: válido (campo opcional)
    elif chance(0.06):
        email = email.upper().replace("@EXAMPLE", "@Example")
    elif chance(0.03):
        email = pad(email)
    telefone = cliente["telefone"]
    if chance(0.12):
        telefone = pick(NULOS_DISFARCADOS)
    elif chance(0.10):
        telefone = re.sub(r"\D", "", telefone)
    documento = re.sub(r"\D", "", cliente["documento"]) if chance(0.08) else cliente["documento"]
    cidade = "" if chance(0.05) else (pad(sujar_caixa(cliente["cidade"])) if chance(0.08) else cliente["cidade"])
    sku = pad(produto["sku"].lower()) if chance(0.06) else produto["sku"]
    categoria = pad(sujar_caixa(produto["categoria"])) if chance(0.15) else produto["categoria"]
    status = pad(sujar_caixa(pedido["status"])) if chance(0.12) else pedido["status"]
    obs = pick(OBSERVACOES) if chance(0.10) else ""
    campos = [
        str(pedido["id"]), str(item_seq), fmt_data(pedido["data"]), pad(nome) if chance(0.06) else nome,
        email, telefone, documento, cidade, sku, categoria, str(quantidade), fmt_preco(preco), status, obs,
    ]
    return {"campos": campos, "canon": canon, "tag": "ok"}


def gerar_itens(clientes):
    itens, pedido_id, dias = [], 10001, (DATA_EXTRACAO - timedelta(days=1) - date(2026, 1, 1)).days
    while len(itens) < N_ITENS:
        cliente = pick(clientes)
        pedido = {
            "id": pedido_id, "data": date(2026, 1, 1) + timedelta(days=rint(0, dias)),
            "status": weighted(STATUS),
        }
        n_itens = min(weighted([(1, 0.45), (2, 0.30), (3, 0.15), (4, 0.10)]), N_ITENS - len(itens))
        escolhidos = []
        while len(escolhidos) < n_itens:
            p = pick(PRODUTOS)
            if p not in escolhidos:
                escolhidos.append(p)
        for seq, produto in enumerate(escolhidos, start=1):
            quantidade = weighted([(1, 0.5), (2, 0.25), (3, 0.15), (4, 0.06), (5, 0.04)])
            itens.append(montar_linha(pedido, seq, produto, cliente, quantidade))
        pedido_id += 1
    return itens


# ---------------------------------------------------------------- defeitos que rejeitam a linha
def aplicar_defeito(item, tipo):
    c, i = item["campos"], {n: k for k, n in enumerate(COLUNAS)}
    if tipo == "quantidade_ausente_ou_texto":
        c[i["quantidade"]] = pick(["", "dois", "2x", " "])
    elif tipo == "quantidade_negativa":
        c[i["quantidade"]] = pick(["-1", "-2", "-3"])
    elif tipo == "quantidade_zero":
        c[i["quantidade"]] = "0"
    elif tipo == "preco_negativo":
        c[i["preco_unitario"]] = "-" + fmt_preco(item["canon"]["preco"], "virgula")
    elif tipo == "preco_zero":
        c[i["preco_unitario"]] = "0,00"
    elif tipo == "preco_nao_numerico":
        c[i["preco_unitario"]] = pick(["N/D", "grátis", "a combinar"])
    elif tipo == "data_impossivel_ou_ilegivel":
        c[i["data_pedido"]] = pick(["31/02/2026", "2026-13-05", "ontem", "", "00/00/0000", "32-01-2026"])
    elif tipo == "data_no_futuro":
        c[i["data_pedido"]] = fmt_data(date(2027, 1, 1) + timedelta(days=rint(0, 180)))
    elif tipo == "email_invalido":
        c[i["cliente_email"]] = pick(["ana.example.com", "ana@", "@example.com", "ana@@example.com",
                                      "ana @example.com", "ana@example"])
    elif tipo == "sku_orfao":
        while True:
            sku = f"{pick(['XYZ', 'ZZZ', 'OLD', 'TST'])}-{rint(100, 999)}"
            if sku not in SKUS:
                break
        c[i["sku"]] = sku
    elif tipo == "chave_vazia":
        c[i[pick(["pedido_id", "item_seq"])]] = ""
    elif tipo == "colunas_a_mais":
        c.append(pick(["lixo", "x", "??"]))
    elif tipo == "colunas_a_menos":
        del c[-1]
    else:
        raise ValueError(tipo)
    item["tag"] = tipo


def copia_exata(item):
    return {"campos": list(item["campos"]), "canon": item["canon"], "tag": "dup_exata", "origem": id(item)}


def copia_quase(item):
    """Mesma linha com outra formatação: depois de limpa, é idêntica à original."""
    i = {n: k for k, n in enumerate(COLUNAS)}
    c = list(item["campos"])
    estilos = ["iso", "br", "traco"]
    d = c[i["data_pedido"]]
    atual = 0 if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) else 1 if "/" in d else 2
    c[i["data_pedido"]] = fmt_data(item["canon"]["data"], estilos[(atual + 1) % 3])
    c[i["cliente_nome"]] = item["canon"]["nome"].upper() if c[i["cliente_nome"]] != item["canon"]["nome"].upper() \
        else item["canon"]["nome"].lower()
    c[i["sku"]] = " " + item["canon"]["sku"].lower()
    novo = fmt_preco(item["canon"]["preco"], "virgula" if "," not in c[i["preco_unitario"]] else "ponto")
    c[i["preco_unitario"]] = novo
    assert c != item["campos"]
    return {"campos": c, "canon": item["canon"], "tag": "dup_quase", "origem": id(item)}


def copia_conflito(item):
    """Mesma chave (pedido_id, item_seq), mas quantidade diferente: a regra de qual vale é do aluno."""
    i = {n: k for k, n in enumerate(COLUNAS)}
    c = list(item["campos"])
    c[i["quantidade"]] = str(item["canon"]["quantidade"] + 1)
    return {"campos": c, "canon": item["canon"], "tag": "dup_conflito", "origem": id(item)}


# ---------------------------------------------------------------- monta o arquivo
def gerar():
    clientes = montar_clientes(250)
    itens = gerar_itens(clientes)
    ordem = list(range(len(itens)))
    shuffle(ordem)
    cursor = 0
    for tipo, n in DEFEITOS:
        for idx in ordem[cursor:cursor + n]:
            aplicar_defeito(itens[idx], tipo)
        cursor += n
    validos = [itens[idx] for idx in ordem[cursor:]]          # só destes saem as duplicatas
    cursor_v = 0
    copias = []
    for fabrica, n in [(copia_exata, N_DUP_EXATA), (copia_quase, N_DUP_QUASE), (copia_conflito, N_DUP_CONFLITO)]:
        copias += [(validos[cursor_v + k], fabrica(validos[cursor_v + k])) for k in range(n)]
        cursor_v += n
    linhas = list(itens)
    for original, copia in copias:                              # a cópia sempre vem DEPOIS do original
        pos = next(k for k, x in enumerate(linhas) if x is original)
        linhas.insert(rint(pos + 1, len(linhas)), copia)
    return linhas, validos


def escrever_csv(caminho: Path, cabecalho, linhas):
    with open(caminho, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";", lineterminator="\n")
        w.writerow(cabecalho)
        w.writerows(linhas)


def sha256(caminho: Path) -> str:
    return hashlib.sha256(caminho.read_bytes()).hexdigest()


def censo(linhas):
    """Conta, sobre as linhas válidas e únicas (tag 'ok'), as sujeiras que devem ser LIMPAS, não rejeitadas."""
    ok = [x for x in linhas if x["tag"] == "ok"]
    i = {n: k for k, n in enumerate(COLUNAS)}
    cont = {}

    def soma(nome, cond):
        cont[nome] = sum(1 for x in ok if cond(x["campos"], x["canon"]))

    soma("data_formato_iso", lambda c, k: re.fullmatch(r"\d{4}-\d{2}-\d{2}", c[i["data_pedido"]]) is not None)
    soma("data_formato_dd/mm/aaaa", lambda c, k: re.fullmatch(r"\d{2}/\d{2}/\d{4}", c[i["data_pedido"]]) is not None)
    soma("data_formato_dd-mm-aaaa", lambda c, k: re.fullmatch(r"\d{2}-\d{2}-\d{4}", c[i["data_pedido"]]) is not None)
    soma("preco_ponto_decimal", lambda c, k: re.fullmatch(r"\d+\.\d{2}", c[i["preco_unitario"]]) is not None)
    soma("preco_virgula_decimal", lambda c, k: re.fullmatch(r"\d+,\d{2}", c[i["preco_unitario"]]) is not None)
    soma("preco_milhar_e_virgula", lambda c, k: re.fullmatch(r"\d{1,3}(\.\d{3})+,\d{2}", c[i["preco_unitario"]]) is not None)
    soma("preco_com_prefixo_rs", lambda c, k: c[i["preco_unitario"]].startswith("R$"))
    texto = ["cliente_nome", "cliente_email", "cidade", "sku", "categoria", "status"]
    soma("espacos_extras_em_algum_campo_de_texto", lambda c, k: any(c[i[n]] != c[i[n]].strip() for n in texto))
    soma("categoria_fora_do_padrao", lambda c, k: c[i["categoria"]] != k["categoria"])
    soma("status_fora_do_padrao", lambda c, k: c[i["status"]] != k["status"])
    soma("sku_fora_do_padrao", lambda c, k: c[i["sku"]] != k["sku"])
    soma("nome_com_caixa_diferente", lambda c, k: c[i["cliente_nome"]].strip() != k["nome"])
    soma("email_ausente", lambda c, k: c[i["cliente_email"]].strip() == "")
    soma("email_com_maiusculas_ou_espacos", lambda c, k: c[i["cliente_email"]].strip() != "" and c[i["cliente_email"]] != k["email"])
    soma("telefone_nulo_disfarcado", lambda c, k: c[i["cliente_telefone"]] in NULOS_DISFARCADOS)
    soma("telefone_so_digitos", lambda c, k: re.fullmatch(r"\d+", c[i["cliente_telefone"]]) is not None)
    soma("documento_sem_pontuacao", lambda c, k: re.fullmatch(r"\d{11}", c[i["cliente_documento"]]) is not None)
    soma("cidade_ausente", lambda c, k: c[i["cidade"]].strip() == "")
    soma("observacao_com_quebra_de_linha", lambda c, k: "\n" in c[i["observacao"]])
    soma("observacao_com_aspas", lambda c, k: '"' in c[i["observacao"]])
    soma("observacao_com_ponto_e_virgula", lambda c, k: ";" in c[i["observacao"]])
    return cont


def principal():
    AMOSTRAS.mkdir(exist_ok=True)
    linhas, validos = gerar()
    i_doc = COLUNAS.index("cliente_documento")
    cpfs = sorted({x["campos"][i_doc] for x in linhas if len(x["campos"]) > i_doc and cpf_valido(x["campos"][i_doc])})
    assert not cpfs, f"documentos fictícios que passam como CPF válido: {cpfs}"
    escrever_csv(AMOSTRAS / "pedidos_sujos.csv", COLUNAS, [x["campos"] for x in linhas])
    escrever_csv(
        AMOSTRAS / "produtos.csv", ["sku", "nome", "categoria", "preco_lista"],
        [[p["sku"], p["nome"], p["categoria"], f"{Decimal(p['centavos']) / 100:.2f}"] for p in PRODUTOS],
    )
    ok = [x for x in linhas if x["tag"] == "ok"]
    total = len(linhas)
    n_rej = sum(n for _, n in DEFEITOS)
    n_dup = N_DUP_EXATA + N_DUP_QUASE + N_DUP_CONFLITO
    cont = censo(linhas)
    pedidos = {x["canon"]["pedido_id"] for x in ok}
    clientes = {x["canon"]["documento"] for x in ok}
    # o gabarito é gerado junto com os dados: os números nunca divergem do arquivo
    md = ["# Gabarito da amostra: Data Engineer\n",
          "> Material de correção. **Não é servido ao aluno** (fica fora de `amostras/`). "
          "Não copie estes números para o enunciado.\n",
          "## Como regenerar\n",
          "```bash\npython content/data-engineer/gabarito/gerar_amostra.py\n```\n",
          f"O gerador usa a seed fixa `{SEED}` e só `random.random()`, então a saída é idêntica a cada execução "
          "(confira os hashes abaixo). Tudo é sintético: nomes inventados, e-mails em `example.com`/`example.org`, "
          "telefones com DDD `00` e documentos iniciados em `000.000.` com dígito verificador inválido "
          "(o gerador falha se algum passar como CPF válido).\n",
          f"- `pedidos_sujos.csv`: SHA-256 `{sha256(AMOSTRAS / 'pedidos_sujos.csv')}`\n"
          f"- `produtos.csv`: SHA-256 `{sha256(AMOSTRAS / 'produtos.csv')}`\n",
          "## Formato\n",
          f"Delimitador `;`, UTF-8, quebra de linha `\\n`, {len(COLUNAS)} colunas. "
          f"Data de extração do desafio: **{DATA_EXTRACAO.isoformat()}** (data depois dela é futura). "
          "Catálogo: 40 SKUs em `produtos.csv`.\n",
          "## Regras de referência\n",
          "Cada linha rejeitada tem **um único** motivo (os defeitos não se sobrepõem). Ordem de avaliação: "
          "número de colunas, chave vazia, data, quantidade, preço, e-mail, SKU no catálogo, chave repetida. "
          "Normalização antes de validar: `strip` em todos os campos; SKU em maiúsculas; e-mail em minúsculas; "
          "datas em `AAAA-MM-DD`, `DD/MM/AAAA` ou `DD-MM-AAAA` (nunca mês/dia); preço com `R$`, ponto de milhar e "
          "vírgula decimal; categoria e status em minúsculas; nome em `title()`. Documento, telefone e e-mail "
          "ausentes (`''`, `N/A`, `-`, `NULL`) viram `NULL` e **não** rejeitam a linha. Chave repetida: "
          "vale a **primeira** ocorrência no arquivo. A regra de e-mail é `[^@\\s]+@[^@\\s]+\\.[^@\\s]+`; "
          "regras diferentes e justificadas pelo aluno podem mudar essa contagem em alguns casos.\n",
          "## Linhas rejeitadas por defeito\n",
          "| Defeito | Linhas |\n|---|---:|"]
    md += [f"| `{t}` | {n} |" for t, n in DEFEITOS]
    md += [f"| **Subtotal** | **{n_rej}** |\n",
           "## Duplicatas (também rejeitadas, com motivo `chave repetida`)\n",
           "| Tipo | Linhas |\n|---|---:|",
           f"| Exatas (byte a byte iguais à original) | {N_DUP_EXATA} |",
           f"| Quase (mesma linha, outra formatação; idênticas depois de limpas) | {N_DUP_QUASE} |",
           f"| Conflitantes (mesma chave, `quantidade` diferente) | {N_DUP_CONFLITO} |",
           f"| **Subtotal** | **{n_dup}** |\n",
           "## Resultado esperado da carga\n",
           "| Métrica | Valor |\n|---|---:|",
           f"| Linhas de dados lidas (sem o cabeçalho) | {total} |",
           f"| Rejeitadas | {n_rej + n_dup} ({n_rej} por defeito + {n_dup} por chave repetida) |",
           f"| Itens carregados | {len(ok)} |",
           f"| Pedidos distintos carregados | {len(pedidos)} |",
           f"| Clientes distintos (por documento) | {len(clientes)} |\n",
           "Invariante: `lidas = carregadas + rejeitadas`. Rodar a carga duas vezes não pode alterar nenhum número.\n",
           "## Sujeiras que devem ser limpas (não rejeitam)\n",
           f"Contadas sobre as {len(ok)} linhas válidas e únicas.\n",
           "| Sujeira | Linhas |\n|---|---:|"]
    md += [f"| `{k}` | {v} |" for k, v in cont.items()]
    (AQUI / "GABARITO.md").write_text("\n".join(md) + "\n", encoding="utf-8", newline="\n")
    print(f"{total} linhas de dados; {n_rej + n_dup} a rejeitar; {len(ok)} a carregar")


if __name__ == "__main__":
    principal()
