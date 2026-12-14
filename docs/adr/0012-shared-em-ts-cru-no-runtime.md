# 0012 — `@cp/shared` como TypeScript cru, também no runtime da api

- **Status:** aceita · 2026-12-08

## Contexto
O `@cp/shared` exporta `.ts` (`"./*": "./src/*.ts"`) e a api é compilada com `nest build` (tsc, saída CommonJS). O Node precisa carregar o shared em produção, sem dependência nova (`tsup`, `swc` em build etc.).

## Decisão
- O Node (≥ 22.18) executa o `.ts` do shared com *type stripping* nativo, e o `require()` de módulo ESM (liberado desde o 22.12) permite que o CommonJS da api o carregue. O link do workspace resolve para `packages/shared/src`, fora de `node_modules`, que é onde o Node aceita tirar tipos.
- O shared usa só sintaxe apagável (`erasableSyntaxOnly: true` no `tsconfig`): sem `enum`, sem parameter properties, sem `namespace`. Imports relativos levam a extensão (`./score.ts`); `rewriteRelativeImportExtensions` fica ligado no `tsconfig.base.json`.
- No build da api (`tsconfig.build.json`), `paths` é zerado: o shared é resolvido pelo `exports` do pacote como biblioteca externa, então o `tsc` não o emite nem reclama de `rootDir`. Nos demais comandos (typecheck, lint, vitest, tsx) o `paths` do `tsconfig.base.json` continua valendo.
- `engines.node` do monorepo passa a `>=22.18`.

## Alternativas consideradas
- **Compilar o shared para `dist/` com exports condicionais:** funciona em qualquer Node 22, mas exige build do shared antes de api, testes e dev, e `dist` desatualizado esconde erro.
- **A api compilando o shared via `paths` e `rootDir` na raiz:** muda a estrutura do `dist` (`dist/apps/api/src/...`), os scripts `start` e a imagem Docker.
- **Bundler (tsup/esbuild):** dependência nova.

## Consequências
- Zero build extra e zero dependência nova; o shared roda igual no vitest, no tsx, no Nest e (por ser TS puro) no navegador.
- Exige Node ≥ 22.18 em dev e no Dockerfile (T2): usar `node:22` atual, nunca uma 22.x antiga. No Node 22 o runtime emite um aviso `ExperimentalWarning` do type stripping.
- Se algum dia o shared precisar de `enum` ou de sintaxe não apagável, o `tsc` acusa (`erasableSyntaxOnly`) e esta ADR deve ser revista (passar para `dist/`).
- O aviso `ExperimentalWarning` do type stripping deve ser silenciado com `--disable-warning=ExperimentalWarning`, nunca com `NODE_NO_WARNINGS`, que esconderia também outros avisos (inclusive de segurança).
- O Node 22 tem fim de suporte em 30/04/2027; a migração para o Node 24 LTS está planejada.
