## Objetivo

Ao final, você consegue explicar o que é um embedding, calcular a similaridade de cosseno entre dois vetores e montar uma busca top-k que encontra textos pelo significado.

## Explicação

Uma cliente digita na central de ajuda: "como faço para cancelar minha assinatura?". O artigo certo se chama "Encerramento de contrato e devolução de valores". Uma busca por palavras-chave não encontra nada, porque "cancelar" e "assinatura" não aparecem no título nem no texto. Para uma pessoa, os dois textos falam da mesma coisa. Para uma busca por palavras, são strings sem relação. Os **embeddings** existem para fechar essa lacuna: buscar pelo significado, não pela grafia.

Um embedding é uma lista de números (um vetor, normalmente com centenas ou milhares de posições) que um **modelo de embeddings** produz a partir de um texto. Esse modelo é diferente do modelo que gera respostas: ele não conversa, só transforma texto em coordenadas. A propriedade que importa é esta: textos com significado parecido ficam em posições próximas nesse espaço, e textos sem relação ficam longe. "Cancelar assinatura" e "encerramento de contrato" resultam em vetores próximos; "receita de bolo" resulta num vetor distante.

Para medir "próximo", usamos a **similaridade de cosseno**: o cosseno do ângulo entre dois vetores. O cálculo é o produto escalar dos vetores dividido pelo produto dos seus comprimentos. O resultado fica entre -1 e 1; quanto mais perto de 1, mais parecidos no significado. O cosseno olha para a direção do vetor e ignora o tamanho, o que é desejável: um texto longo e um curto sobre o mesmo assunto devem ser considerados parecidos. Quando os vetores já vêm normalizados (comprimento 1), o cosseno é só o produto escalar, e muitos provedores já entregam vetores assim. Confira na documentação do seu modelo.

Com isso, a busca vetorial fica simples:

1. **Indexação (offline):** para cada documento, gere o embedding e guarde o vetor junto do texto original.
2. **Consulta (online):** gere o embedding da pergunta, calcule o cosseno contra todos os vetores guardados e devolva os **top-k** mais próximos, isto é, os k de maior similaridade.

Algumas regras decorrem disso e valem a pena memorizar. Primeiro, **use o mesmo modelo de embeddings** para os documentos e para as perguntas. Vetores de modelos diferentes não são comparáveis, e muitas vezes nem têm o mesmo tamanho. Se você trocar de modelo, precisa reindexar tudo. Segundo, **o embedding dos documentos se calcula uma vez e se guarda**, porque gerar embeddings também consome tokens e custa. Só a pergunta é embutida a cada consulta. Terceiro, para poucos milhares de vetores, um array em memória e um laço que calcula o cosseno de cada um bastam. Para volumes grandes existem bancos vetoriais com índices aproximados (que trocam um pouco de precisão por velocidade); adote um quando medir que precisa, não antes.

Agora os limites, que são tão importantes quanto as vantagens. A busca top-k **sempre devolve k resultados**, mesmo quando nenhum é relevante, porque ela só ordena por proximidade. Por isso se define um **limiar mínimo de similaridade**: abaixo dele, considera-se que o acervo não tem resposta. A similaridade também não é verdade: um trecho parecido pode ser o errado. E embeddings costumam ir mal com identificadores exatos, como códigos de pedido, siglas e números, onde uma busca por palavras-chave acerta. Sistemas maduros combinam as duas (busca híbrida), mas o essencial é saber que nenhuma das duas é perfeita.

No código abaixo, o `embed` é uma interface: no seu projeto ele chamaria o modelo de embeddings de um provedor. Para o exemplo rodar offline, usamos uma versão de brinquedo que só conta palavras; ela serve para ver a mecânica (cosseno e top-k), mas **não entende sinônimos**. Só um modelo de embeddings de verdade faz "cancelar" ficar perto de "encerramento".

## Exemplo

```ts
// Interface própria e mínima. Na prática, `embed` chama o modelo de embeddings do seu
// provedor (confira o nome e os parâmetros na documentação atual). Troque só esta função.
type Embed = (texts: string[]) => Promise<number[][]>;

// EMBEDDING DE BRINQUEDO, só para rodar offline: conta palavras em 512 "caixas" (hash).
// Ele NÃO captura significado/sinônimos; um modelo real captura.
const toyEmbed: Embed = async (texts) =>
  texts.map((t) => {
    const v = new Array<number>(512).fill(0);
    for (const w of t.toLowerCase().match(/\p{L}+/gu) ?? []) {
      let h = 0;
      for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 512;
      v[h]! += 1;
    }
    return v;
  });

// cosseno = (a · b) / (|a| × |b|)  → 1 = mesma direção, 0 = sem relação
function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb); // vetor zerado: evita divisão por 0
}

type Doc = { id: string; text: string };

async function topK(embed: Embed, docs: Doc[], query: string, k: number, minScore: number) {
  // Indexação: em produção, isto roda UMA vez e o resultado é guardado.
  const docVectors = await embed(docs.map((d) => d.text));
  // Consulta: só a pergunta é embutida a cada busca, pelo MESMO modelo.
  const [q] = await embed([query]);
  return docs
    .map((d, i) => ({ id: d.id, score: cosine(q!, docVectors[i]!) }))
    .filter((r) => r.score >= minScore) // abaixo do limiar = "não há nada relevante"
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const docs: Doc[] = [
  { id: 'reembolso', text: 'Para pedir reembolso de uma compra, abra o pedido e clique em solicitar reembolso.' },
  { id: 'senha', text: 'Para trocar a senha, acesse o perfil e escolha redefinir senha.' },
  { id: 'entrega', text: 'O prazo de entrega começa a contar depois da confirmação do pagamento.' },
];

topK(toyEmbed, docs, 'como pedir reembolso da compra', 2, 0.2).then(console.log);
```

Teste mudar o `minScore` para `0.9` e a pergunta para algo fora do assunto, como "receita de bolo": a lista volta vazia. É isso que impede o sistema de responder com um trecho irrelevante só porque ele foi o "menos pior".

## Armadilhas comuns

- **Misturar modelos de embeddings entre documentos e perguntas.** Acontece ao trocar de modelo sem reindexar. O efeito são resultados sem sentido ou erro de dimensão. Como evitar: registre o nome do modelo junto do índice e reindexe tudo quando ele mudar.
- **Recalcular os embeddings dos documentos a cada consulta.** Acontece por não separar indexação de consulta. O efeito é custo e latência altos para nada. Como evitar: gere uma vez, guarde e embuta só a pergunta.
- **Aceitar sempre o top-k, sem limiar.** Acontece porque a busca "sempre acha algo". O efeito é entregar ao modelo trechos irrelevantes, que viram respostas erradas. Como evitar: defina uma similaridade mínima e trate "nenhum resultado" como um caso válido.
- **Esperar que embeddings resolvam códigos e termos exatos.** Acontece ao tratar a busca vetorial como mágica. O efeito é não achar "pedido 8841" ou uma sigla específica. Como evitar: combine com busca por palavras-chave quando houver identificadores.
- **Comprar um banco vetorial antes de precisar.** Acontece por moda. O efeito é infraestrutura a mais para um acervo pequeno. Como evitar: comece com um array em memória e migre quando medir o gargalo.

## Explique com suas palavras

Explique como uma busca por embeddings consegue achar "encerramento de contrato" a partir de "como cancelo minha assinatura", como o top-k e o limiar de similaridade funcionam juntos e por que as perguntas e os documentos precisam usar o mesmo modelo.

## Resumo para a IA

- Um embedding é um vetor numérico gerado por um modelo de embeddings a partir de um texto; textos de significado parecido ficam próximos no espaço vetorial.
- Isso permite buscar por significado: a pergunta "cancelar assinatura" encontra "encerramento de contrato" mesmo sem palavras em comum, o que a busca por palavras-chave não faz.
- A proximidade é medida pela similaridade de cosseno (produto escalar dividido pelo produto dos comprimentos), com valores de -1 a 1, onde perto de 1 significa mais parecido; ela ignora o tamanho do texto.
- A busca vetorial indexa os documentos uma vez (guardando os vetores), embute a pergunta a cada consulta e devolve os top-k de maior similaridade.
- Documentos e perguntas precisam usar o mesmo modelo de embeddings; trocar de modelo exige reindexar.
- O top-k sempre devolve k itens, então é preciso um limiar mínimo de similaridade para reconhecer que não há resultado relevante.
- Similaridade não garante correção, e embeddings costumam falhar com identificadores exatos (códigos, siglas), onde a busca por palavras-chave ajuda; por isso se combinam as duas.
