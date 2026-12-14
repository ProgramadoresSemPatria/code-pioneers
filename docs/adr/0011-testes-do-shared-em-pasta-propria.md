# 0011 — Testes do `packages/shared` em pasta própria

- **Status:** aceita · 2026-12-08

## Contexto
A convenção era "testes ao lado do código". No `packages/shared` isso põe `content.test.ts` dentro de `src/`, e `src/` é o que o pacote exporta (`"./*": "./src/*.ts"`) e o que roda no navegador. Arquivos de teste ali viram subpaths importáveis (`@cp/shared/content.test`) e entram no que o web pode empacotar. Além disso, o shared tem muitos contratos pequenos (DTOs, schemas de IA), e um espelho `test/` deixa claro qual teste cobre qual arquivo.

## Decisão
- No `packages/shared`, os testes ficam em `packages/shared/test/`, espelhando `src/`: `test/dto/auth.test.ts` testa `src/dto/auth.ts`.
- O `vitest.config.mts` do shared inclui `test/**/*.test.ts` e o `tsconfig.json` inclui `test`, para o `typecheck` e o lint cobrirem os testes.
- Os testes importam o código por caminho relativo com extensão (`../src/content.ts`).
- Na `apps/api` nada muda: unitários ao lado do código (`*.test.ts`), e2e em `apps/api/test/*.e2e-spec.ts`.

## Alternativas consideradas
- **Manter ao lado do código:** consistente com o resto, mas mistura teste com o que o pacote publica.
- **Excluir `*.test.ts` do `exports`:** o mapa `./*` não permite excluir por padrão, e o risco de empacotar no web continuaria.

## Consequências
- Quem muda `src/x.ts` abre também `test/x.test.ts`. O mapa de donos de `docs/team.md` continua valendo: o teste tem o mesmo dono do arquivo testado.
- É a única exceção à regra "testes ao lado do código"; `CLAUDE.md` e `docs/team.md` registram isso.
