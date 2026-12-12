## Objetivo

Ao final, você consegue estimar quantos tokens uma chamada a um LLM consome, calcular o custo dela e reduzir esse custo sem quebrar a conversa.

## Explicação

Imagine um assistente de suporte que atende 20 mil conversas por dia. Na primeira versão, a cada mensagem do cliente o código envia ao modelo o prompt de sistema, a conversa inteira até ali e a nova pergunta. Nos testes, com conversas de 3 mensagens, tudo parecia barato. Em produção, as conversas passaram de 20 mensagens e a conta do mês veio várias vezes maior do que a previsão. Nada quebrou: o código fazia exatamente o que foi escrito. O erro foi não entender o que você paga quando chama um LLM.

Comece pela unidade de cobrança: o **token**. Um modelo de linguagem não lê palavras nem letras, e sim pedaços de texto chamados tokens. Uma palavra curta e comum costuma ser um token só; uma palavra longa, rara ou com acento pode virar vários. Números, código e URLs também consomem muitos tokens. Por isso "quantas palavras?" é uma medida ruim, e "quantos tokens?" é a medida certa. Cada provedor tem o seu próprio tokenizador, então o mesmo texto rende contagens diferentes entre modelos. Para um planejamento rápido, vale uma regra grosseira (em torno de 4 caracteres por token em inglês, e normalmente um pouco menos em português). Para medir de verdade, use o campo de uso que a própria resposta do provedor devolve.

Todo modelo tem uma **janela de contexto**: o máximo de tokens que ele consegue considerar de uma vez, somando o que você envia (entrada) e o que ele gera (saída). O modelo **não tem memória** entre chamadas. Quando uma conversa "lembra" do que foi dito antes, é porque o seu código reenviou aquele histórico. Isso explica a história do começo: na mensagem 20, você paga de novo pelas 19 anteriores. O custo total de uma conversa não cresce de forma linear com o número de mensagens, porque cada mensagem nova carrega todas as anteriores junto.

Agora a conta. O custo de uma chamada é:

`custo = tokens de entrada × preço de entrada + tokens de saída × preço de saída`

Os preços são cobrados por volume de tokens (normalmente por milhão), e o preço da saída costuma ser maior que o da entrada. Os valores mudam com frequência, variam por modelo e por provedor, então nunca os escreva fixos no código nem no texto: coloque-os em configuração e consulte a página de preços do provedor. O que não muda é o raciocínio, e é ele que você precisa dominar.

Com a fórmula em mãos, você enxerga as alavancas de redução de custo:

- **Enxugar o prompt de sistema.** Ele viaja em toda chamada. Cem tokens a menos, multiplicados por milhões de chamadas, é dinheiro real.
- **Limitar o histórico.** Envie só as mensagens mais recentes que cabem num orçamento, ou resuma as antigas.
- **Enviar só o que é relevante.** Em vez de colar um manual inteiro, recupere os trechos certos (é a ideia do RAG, que você verá no Nível 1).
- **Limitar a saída.** Defina um teto de tokens gerados e peça respostas curtas quando couber.
- **Escolher o modelo pelo trabalho.** Tarefas simples, como classificar ou extrair um campo, muitas vezes não precisam do modelo maior.
- **Aproveitar recursos do provedor**, como cache de prompt, quando existirem. Confira na documentação atual como funcionam e quanto custam.

Há ainda um limite que não é de dinheiro: se entrada mais saída passam da janela de contexto, a chamada falha ou o texto é cortado. Por isso você precisa de um orçamento explícito: quanto reservar para o sistema, quanto para o histórico, quanto para os documentos e quanto para a resposta. Medir antes de enviar é mais barato do que descobrir o problema na fatura.

Resumindo o modelo mental: tokens são a unidade, o contexto é um orçamento compartilhado entre entrada e saída, o modelo não guarda estado e o custo é a soma ponderada dos tokens. No código abaixo, você vai estimar tokens, calcular o custo e cortar o histórico para caber num orçamento.

## Exemplo

Este código roda sem chave de API. Os preços são **ilustrativos**: troque pelos valores atuais do seu provedor. A estimativa de tokens é grosseira de propósito; em produção, prefira o `usage` devolvido pela resposta.

```ts
type Prices = { inputPerMTok: number; outputPerMTok: number }; // preço por 1 milhão de tokens
type Usage = { inputTokens: number; outputTokens: number };
type Msg = { role: 'user' | 'assistant'; text: string };

// Estimativa grosseira (~4 caracteres por token). Serve para planejar orçamento,
// não para cobrar ninguém: a contagem exata vem do tokenizador/`usage` do provedor.
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

// custo = entrada × preço de entrada + saída × preço de saída
const cost = (u: Usage, p: Prices): number =>
  (u.inputTokens * p.inputPerMTok + u.outputTokens * p.outputPerMTok) / 1_000_000;

// Mantém as mensagens MAIS RECENTES que cabem no orçamento de entrada.
// Percorre de trás para frente: o contexto recente costuma importar mais.
function fitHistory(history: Msg[], budgetTokens: number): Msg[] {
  const kept: Msg[] = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const tokens = estimateTokens(history[i]!.text);
    if (used + tokens > budgetTokens) break; // parar no primeiro que não cabe evita "buracos" no meio da conversa
    kept.unshift(history[i]!);
    used += tokens;
  }
  return kept;
}

// --- Simulação: conversa de 20 turnos ---
const prices: Prices = { inputPerMTok: 3, outputPerMTok: 15 }; // ILUSTRATIVO
const system = 'Você é o assistente de suporte da loja. '.repeat(20); // prompt de sistema
const history: Msg[] = [];
let fullInput = 0; // enviando o histórico inteiro
let cutInput = 0; // enviando só o que cabe em 500 tokens
let output = 0;

for (let turn = 1; turn <= 20; turn++) {
  const question = `Pergunta ${turn}: ` + 'detalhe do problema '.repeat(10);
  history.push({ role: 'user', text: question });

  const sys = estimateTokens(system);
  fullInput += sys + history.reduce((n, m) => n + estimateTokens(m.text), 0);
  cutInput += sys + fitHistory(history, 500).reduce((n, m) => n + estimateTokens(m.text), 0);

  const answer = 'resposta do assistente '.repeat(25);
  output += estimateTokens(answer);
  history.push({ role: 'assistant', text: answer });
}

const full = cost({ inputTokens: fullInput, outputTokens: output }, prices);
const cut = cost({ inputTokens: cutInput, outputTokens: output }, prices);
console.log(`tokens de entrada: ${fullInput} (histórico inteiro) vs ${cutInput} (orçamento de 500)`);
console.log(`custo por conversa: US$ ${full.toFixed(4)} vs US$ ${cut.toFixed(4)}`);
console.log(`em 20 mil conversas/dia: US$ ${(full * 20000).toFixed(0)} vs US$ ${(cut * 20000).toFixed(0)}`);
```

Repare que o custo de saída é o mesmo nos dois cenários: a economia vem toda da entrada. Repare também que `fitHistory` troca qualidade por custo, porque o modelo deixa de ver mensagens antigas. Quando isso importa, a saída é resumir o histórico antigo em vez de simplesmente descartá-lo.

## Armadilhas comuns

- **Contar palavras em vez de tokens.** Acontece porque "palavra" parece a unidade natural. O efeito é estourar a janela de contexto ou subestimar o custo, principalmente com código, números e textos em português. Como evitar: meça tokens com o tokenizador ou o `usage` do provedor e deixe uma folga no orçamento.
- **Reenviar o histórico inteiro sem limite.** Acontece porque o modelo "precisa lembrar". O efeito é custo e latência crescendo a cada mensagem até a conversa falhar. Como evitar: defina um orçamento de histórico, corte pelas mensagens mais recentes ou resuma as antigas.
- **Esquecer que a saída também usa a janela e custa mais.** Acontece quando só a entrada entra na conta. O efeito é resposta cortada no meio ou fatura acima do previsto. Como evitar: reserve espaço para a saída e defina um teto de tokens gerados.
- **Colocar preço e limite de contexto fixos no código ou na documentação.** Acontece porque o valor "é esse hoje". O efeito é cálculo errado silenciosamente quando o provedor muda algo. Como evitar: leia esses valores de configuração, com a data da última conferência anotada.
- **Medir custo só com conversas curtas de teste.** Acontece porque o ambiente de teste não se parece com o uso real. O efeito é descobrir o problema só na primeira fatura. Como evitar: simule conversas longas e multiplique pelo volume esperado antes de lançar.

## Explique com suas palavras

Uma equipe percebeu que o custo do seu chatbot cresce mais rápido do que o número de mensagens por conversa. Explique por que isso acontece e descreva duas mudanças que reduzem o custo, dizendo o que cada uma troca em qualidade ou complexidade.

## Resumo para a IA

- O token é a unidade de processamento e de cobrança do modelo; não equivale a uma palavra, e a contagem varia conforme o tokenizador do modelo.
- A janela de contexto é um limite compartilhado: tokens de entrada mais tokens de saída precisam caber nela.
- O modelo não tem memória entre chamadas; o histórico da conversa só existe porque o código o reenvia a cada chamada.
- Por causa do reenvio, cada mensagem nova repete o custo das anteriores, e o custo total da conversa cresce mais rápido do que o número de mensagens.
- Custo = tokens de entrada × preço de entrada + tokens de saída × preço de saída, e os preços variam por modelo e mudam com o tempo, então ficam em configuração.
- Reduções válidas: enxugar o prompt de sistema, limitar ou resumir o histórico, enviar só trechos relevantes, limitar a saída, usar um modelo menor para tarefas simples.
- Cortar ou resumir o histórico economiza tokens, mas pode fazer o modelo perder informação antiga; é um trade-off a ser dito.
- A contagem exata vem do `usage` da resposta ou do tokenizador do provedor; estimativas por caracteres só servem para planejar.
