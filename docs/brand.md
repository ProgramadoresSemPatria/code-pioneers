# Marca Code Pioneers

Prancha completa (4 telas, licença OFL das fontes no comentário): [`brand/branding-e-logo.html`](brand/branding-e-logo.html).

## Conceito
- O `^` é o **cume** da trilha e o *caret* do código.
- A **bandeira** no topo é o certificado: o ponto que o aluno planta ao chegar lá.

## Regras
- Roxo é o **único acento**. Verde só quando algo foi aprovado ou validado.
- Área de respiro mínima ao redor do símbolo: a altura da bandeira.
- De 16 a 32 px o mastro sai e a bandeira cresce (`apps/web/src/app/icon.svg`).
- Em fundo claro, a bandeira usa `#6d5ce8` e o traço `#0a0a0c`.

## Variações e onde usar
| Variação | Arquivo / componente | Uso |
|---|---|---|
| Padrão (bandeira roxa, traço claro) | `Logo variant="default"`, `brand/simbolo.svg`, `brand/logo.svg` | interface escura, README |
| Claro | `Logo variant="light"`, `brand/logo-light.svg` | fundos claros, documentos |
| Mono | `Logo variant="mono"` | uma cor só (`currentColor`), carimbos, impressão |
| App | `Logo variant="app"`, `apple-icon.png` | ícone de app, avatar |
| Favicon | `apps/web/src/app/icon.svg` | 16–32 px |
| Compartilhamento | `apps/web/src/app/opengraph-image.png` (1200×630) | LinkedIn, Discord, README |

O componente é `apps/web/src/components/ui/Logo.tsx`; o logo horizontal é `Brand.tsx`.

## Paleta
Fonte única: tokens de `apps/web/src/app/globals.css`. Não duplique valores no código.

| Papel | Token | Valor |
|---|---|---|
| Fundo | `--color-bg` | `#0a0a0c` |
| Superfície | `--color-surface` | `#121217` |
| Texto | `--color-text` | `#f3f2f7` |
| Texto secundário | `--color-muted` | `#9c9aa8` |
| Texto discreto | `--color-faint` | `#817f8d` |
| Acento | `--color-accent` | `#8b7cf6` |
| Texto sobre acento | `--color-accent-ink` | `#0c0a17` |
| Aprovado | `--color-ok` | `#5fd3a0` |
| Erro | `--color-danger` | `#f58a8a` |

## Tipografia
- **Fraunces 600** só em destaque: hero, resultado, certificado (`font-display`).
- **Plus Jakarta Sans 400–700** no resto da interface. Corpo a 16 px.

## Imagens geradas
`apple-icon.png` e `opengraph-image.png` foram geradas uma vez a partir das pranchas (Playwright). Se a marca mudar, gere de novo e troque os arquivos.
