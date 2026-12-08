# 0010 — Somente serviços e bibliotecas gratuitos

- **Status:** aceita · 2026-12-07 (a API de IA está pendente; ver abaixo)
- **Contexto:** o time quer custo zero. Os limites dos planos gratuitos foram conferidos em 2026-12-07 e podem mudar: confira de novo na T2.
- **Decisão:**

| Necessidade | Escolha (grátis) | Limite relevante | Alternativa grátis |
|---|---|---|---|
| Web | Vercel Hobby | uso não comercial | Netlify / Cloudflare Pages |
| API + worker | **Koyeb free instance**, um único processo (`RUN_WORKER=true`) | 1 instância; dorme após 1 h sem tráfego e acorda em segundos | Render free (dorme após 15 min, cerca de 1 min para acordar; sem background worker grátis) |
| Banco | **Neon free** (PostgreSQL, sem cartão) | 1 GB por projeto, 100 CU-h/mês, dorme após 5 min | Supabase free |
| Fila | **pg-boss** (MIT) sobre o mesmo Postgres | nenhum serviço extra | BullMQ + Upstash free (descartado: o polling do BullMQ consome a cota de comandos) |
| PDF | **pdf-lib + qrcode**, gerado sob demanda em `GET /certificates/:code/pdf` | nada armazenado | — |
| E-mail | **Brevo free** via SMTP (nodemailer) | 300 e-mails/dia; remetente verificado | Gmail SMTP com senha de app (cerca de 500/dia) |
| E-mail local | Mailpit (docker) | — | — |
| GitHub | API REST com token pessoal | 5.000 requisições/h | sem token: 60/h |
| Assinatura | `node:crypto` / WebCrypto | — | — |

- **Removidos:** Redis/BullMQ, S3/MinIO e Resend (exigia domínio próprio), além de Railway e Fly (sem plano gratuito).
- **Consequências:**
  - A API e o worker rodam no mesmo processo em produção, mas a fila continua separando o request da chamada à IA (ADR 0004).
  - O pg-boss faz polling, o que mantém o Neon acordado e gasta CU-h. Seis dias cabem na cota.
  - As instâncias gratuitas dormem. Antes da demo, abra o site com antecedência.
  - O PDF não fica guardado: ele é reconstruído a partir do certificado assinado, que é a fonte da verdade.

## Pendente: IA (Anthropic)
A API do Claude **não tem plano gratuito**. Desenvolvimento, testes e E2E rodam com `AI_MODE=mock`, sem custo. Para a IA de verdade na demo, o time decide entre:
1. Usar créditos do hackathon ou da Anthropic, se houver.
2. Pagar centavos com um modelo mais barato.
3. Trocar de provedor.

Decisão registrada aqui quando for tomada.
