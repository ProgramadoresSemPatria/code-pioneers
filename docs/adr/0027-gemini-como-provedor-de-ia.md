# 0027 — Gemini Flash como provedor de IA

- **Status:** aceita · 2026-12-13
- **Substitui em parte:** ADR 0004 (o provedor e o modelo; o resto da 0004 continua valendo)

## Contexto
O modo `live` chamava o Claude (`@anthropic-ai/sdk`), pago por token. Para o hackathon e a demo, o time precisa rodar a IA de verdade sem custo. O `AiService` já isola a IA atrás de um contrato pequeno: tarefa → prompt `*.v1.md` → saída JSON validada por Zod.

## Decisão
- O único provedor do modo `live` é o **Gemini Flash**, pelo free tier do Google AI Studio, com o SDK oficial `@google/genai`. O `@anthropic-ai/sdk` sai do projeto.
- Configuração: `AI_MODE=live`, `AI_MODEL` (ex.: `gemini-flash-latest`; continua obrigatório no boot, ver `resolveAiModel`) e `GEMINI_API_KEY`, só no processo `jobs`.
- Saída estruturada: o schema Zod vira JSON Schema (`z.toJSONSchema`, sem `$schema`) em `responseJsonSchema`, com `responseMimeType: application/json`. A saída continua passando por `schema.safeParse` antes de virar nota.
- O `effort` de cada tarefa (`AI_EFFORT`) vira `thinkingLevel` (`low/medium/high` → `LOW/MEDIUM/HIGH`).
- Mapeamento de término: `MAX_TOKENS` → erro de truncamento (tenta de novo); `SAFETY`, `PROHIBITED_CONTENT`, `BLOCKLIST`, `SPII` ou `promptFeedback.blockReason` → `AiRefusalError` (não repete); outro motivo diferente de `STOP` → `AiOutputError`.
- Os prompts `*.v1.md` não mudam: já eram independentes de provedor.

## Alternativas consideradas
- **Grok (xAI):** não tem free tier permanente, só créditos promocionais. Rejeitada.
- **Groq / OpenRouter (modelos abertos, `:free`):** gratuitos, mas a saída estruturada é menos garantida e os limites variam por modelo. Fica como opção futura.
- **Manter o Claude:** melhor histórico no projeto, mas com custo por token no desenvolvimento e na demo. Rejeitada.
- **Manter os dois atrás de `AI_PROVIDER`:** preserva a volta sem PR, mas mantém uma dependência e um caminho de código que ninguém vai usar. Rejeitada; voltar ao Claude seria uma nova ADR.

## Consequências
- **Privacidade (LGPD):** no free tier, o Google pode usar entradas e saídas para melhorar os produtos dele, e isso inclui as submissões dos alunos. Aceitável para hackathon e demo; em produção com alunos reais, usar a camada paga do Gemini.
- **Rate limit do free tier:** o erro 429 sobe como erro comum, e o BullMQ tenta de novo (até 3 tentativas, depois `FAILED_AI` com retry).
- Sem fallback de modelo no servidor: se o modelo do Gemini cair, o job falha e tenta de novo.
- `aiModel` grava a versão devolvida pelo Gemini (`modelVersion`); avaliações antigas continuam com o nome do modelo do Claude.
- Dependência nova `@google/genai` (mantida pela Google); o postinstall do `protobufjs` fica bloqueado em `allowBuilds`, porque só confere versão.
