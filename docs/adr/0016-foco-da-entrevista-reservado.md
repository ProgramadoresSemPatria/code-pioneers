# 0016 — "Foco da entrevista" não sai pela API pública

- **Status:** aceita · 2026-12-11

## Contexto
A `rubrica.md` de cada trilha tem a seção `## Foco da entrevista`, com os pontos que a entrevista por IA (T14) vai cobrar. `GET /trails/:slug/challenge` é público e devolve a rubrica para o aluno se preparar para o prático. Expor o foco da entrevista permitiria decorar as respostas antes de ser avaliado.

## Decisão
- `GET /trails/:slug/challenge` devolve a rubrica **sem** a seção `## Foco da entrevista`: do cabeçalho até o próximo cabeçalho de mesmo nível ou superior, ou até o fim do arquivo. O título é comparado sem diferença de caixa nem de espaços (`stripSection`, em `apps/api/src/trails/strip-section.ts`).
- O arquivo em disco não muda. A T14 lê a rubrica inteira, no servidor.

## Alternativas consideradas
- **Mover o foco para outro arquivo** (por exemplo `entrevista.md`): mais simples de cortar, mas muda o formato de `content/` e o `content:check`. Rejeitada por ora.
- **Manter público:** rejeitada, pelo risco de decorar a entrevista.
- **Remover o `rubrica` do DTO:** o aluno perde os critérios do prático, que são úteis e públicos.

## Consequências
- O corte é por texto: um cabeçalho escrito fora do padrão (por exemplo com outro título) não é cortado. Quem escreve a rubrica deve manter o título exato.
- Qualquer consumidor novo da rubrica por rota pública precisa passar pelo mesmo corte.
