# 0027 — Provedor de IA configurável (Gemini Flash como padrão)

- **Status:** aceita · 2026-12-13
- **Complementa:** ADR 0004 (IA somente nos jobs)

## Contexto
O modo `live` chamava só o Claude (`@anthropic-ai/sdk`), pago por token. Para o hackathon e a demo, o time precisa rodar a IA de verdade sem custo. O `AiService` já isola a IA atrás de um contrato pequeno: tarefa → prompt `*.v1.md` → saída JSON validada por Zod.

## Decisão
- Nova variável `AI_PROVIDER=gemini|anthropic`, lida no boot por `resolveAiProvider` (`apps/api/src/jobs/ai/ai-mode.ts`). Ausente ou vazia vale `gemini`; valor desconhecido derruba o boot.
- **Gemini Flash** (free tier do Google AI Studio, SDK oficial `@google/genai`) é o padrão: `AI_MODEL=gemini-flash-latest`, chave em `GEMINI_API_KEY` (só no processo `jobs`).
- Saída estruturada: o schema Zod vira JSON Schema (`z.toJSONSchema`, sem `$schema`) em `responseJsonSchema`, com `responseMimeType: application/json`. A saída continua passando por `schema.safeParse` antes de virar nota.
- O `effort` por tarefa vira `thinkingLevel` (`low/medium/high` → `LOW/MEDIUM/HIGH`).
- Mapeamento de término: `MAX_TOKENS` → erro de truncamento (tenta de novo); `SAFETY`, `PROHIBITED_CONTENT`, `BLOCKLIST`, `SPII` ou `promptFeedback.blockReason` → `AiRefusalError` (não repete); outro motivo diferente de `STOP` → `AiOutputError`.
- O caminho Anthropic continua igual e é escolhido com `AI_PROVIDER=anthropic`.
- Os prompts `*.v1.md` não mudam: já são independentes de provedor.

## Alternativas consideradas
- **Grok (xAI):** não tem free tier permanente, só créditos promocionais. Rejeitada.
- **Groq / OpenRouter (modelos abertos, `:free`):** gratuitos, mas a saída estruturada é menos garantida e os limites variam por modelo. Fica como opção futura.
- **Manter só o Claude:** melhor qualidade, mas com custo por token durante o desenvolvimento e a demo. Mantido como opção, não como padrão.
- **Trocar de vez (remover o Anthropic):** menos código, mas perde o caminho já testado e a opção de voltar sem PR. Rejeitada.

## Consequências
- **Privacidade (LGPD):** no free tier, o Google pode usar entradas e saídas para melhorar os produtos dele, e isso inclui as submissões dos alunos. Aceitável para hackathon e demo; em produção com alunos reais, usar a camada paga do Gemini ou `AI_PROVIDER=anthropic`.
- **Rate limit do free tier:** o erro 429 sobe como erro comum, e o BullMQ tenta de novo (até 3 tentativas, depois `FAILED_AI` com retry).
- Sem o fallback de servidor da Anthropic: se o modelo do Gemini cair, o job falha e tenta de novo.
- `aiModel` passa a gravar a versão do Gemini (`modelVersion`) quando ele é o provedor.
- Dependência nova `@google/genai` (mantida pela Google); o postinstall do `protobufjs` fica bloqueado em `allowBuilds`, porque só confere versão.
