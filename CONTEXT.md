# CONTEXT — domínio e regras de negócio

> Para você e para o agente. Aqui está **o que o sistema é e as regras que ele segue**. Comandos, pastas e convenções de código estão em `CLAUDE.md`. O porquê de cada decisão está em `docs/adr/`.

## 1. O domínio em uma frase
Uma plataforma que **certifica profissionais de tech** em uma de três trilhas. O certificado **se defende sozinho** porque cada etapa confere a anterior: o aluno entrega código e depois o defende numa entrevista com IA. Quem copiou não consegue explicar as decisões.

## 2. Glossário

| Termo | Significado |
|---|---|
| **Trilha** (`Trail`) | um dos 3 perfis certificados: `full-stack-engineer`, `ai-engineer`, `data-engineer` |
| **Matrícula** (`Enrollment`) | o vínculo aluno ↔ trilha. Só uma ativa (`IN_PROGRESS`, `ASSESSING`, `APPROVED`, `CERTIFIED`) por aluno |
| **Módulo / Aula** | o conteúdo da trilha. "Fundamentos" já vem liberado; "Nível 1" começa travado |
| **Checagem de entendimento** | o aluno explica a aula com as próprias palavras; a IA dá nível 1–5 + feedback |
| **Avaliação** (`Assessment`) | `EXAM` (prova), `PRACTICAL` (desafio prático), `INTERVIEW` (entrevista). Uma de cada por matrícula |
| **Variante** | a prova de cada aluno: 10 de 20 questões + ordem das alternativas, derivadas da seed `HMAC(VARIANT_SECRET, assessmentId)` |
| **Desafio prático** | projeto entregue como repositório público no GitHub, avaliado por rubrica da IA |
| **Ponto de decisão** | uma escolha do código do aluno que a IA usa como tema de pergunta na entrevista |
| **Acompanhamento** | nota que vem das aulas concluídas + média das checagens |
| **Sinal de integridade** | `paste`, `tab_blur`, `fast_typing`, `inconsistency`. É sinal, **nunca** reprovação |
| **Nível de integridade** | Alta / Média / Baixa, calculado a partir dos sinais e exibido no certificado |
| **Código público** | `TLFS26-XXXX-XXXX-XXXX`: `TL` + sigla da trilha + ano; corpo Crockford com dígito verificador |
| **Liberação** | o passo depois da aprovação: o aluno recebe um **link** e um **código de liberação** e, logado, usa os dois para criar o certificado |
| **Código de recuperação** | 12 caracteres (`XXXX-XXXX-XXXX`) mostrados uma vez no cadastro; serve para redefinir a senha sem e-mail e **gira** a cada uso (ADR 0015) |
| **Código de liberação** | 12 caracteres (`XXXX-XXXX-XXXX`) mostrados uma vez junto com o link; o banco guarda só o hash |
| **Payload assinado** | o JSON canônico do certificado, assinado com Ed25519 |
| **Evidências** | o que o `/verify` mostra além de "válido": repositório, habilidades e, com consentimento, trechos da entrevista |
| **Revogação** | invalidação de um certificado por um admin, com motivo |

## 3. Entidades principais

| Entidade | O que guarda | Regras |
|---|---|---|
| `User` | nome, e-mail, hash da senha, papel `STUDENT`/`ADMIN`, hash do código de recuperação, tentativas/bloqueio, `sessionVersion` | e-mail único; trocar a senha derruba as sessões abertas |
| `Trail` → `Module` → `Lesson` | catálogo das trilhas (vem de `content/<trilha>/`) | 2 módulos × 3 aulas por trilha |
| `Enrollment` | aluno, trilha, status, `shareEvidence` | **uma ativa por aluno, garantida no banco** (índice parcial) |
| `LessonProgress` | segundos assistidos / leitura, `completedAt` | por matrícula |
| `ComprehensionCheck` | explicação do aluno, `aiLevel` 1–5, feedback, status | exige a aula concluída |
| `Question` | enunciado, 4 alternativas, gabarito, dificuldade | gerada por IA, **revisada por humano** |
| `Assessment` | tipo, status, seed, nota, `rubricVersion`, `aiModel` | uma de cada tipo por matrícula |
| `AssessmentAnswer` | resposta da prova, acerto, tempo | — |
| `PracticalSubmission` | URL do repositório, commit, review da IA | só repositório público |
| `InterviewTurn` | turno da IA ou do candidato, rubrica | 5 respostas do candidato |
| `IntegrityEvent` | tipo, severidade, dados | severidade calculada no servidor |
| `Certificate` | código público, notas, nível, integridade, assinatura, status | um por matrícula; o PDF é gerado na hora |
| `CertificateRelease` | hashes do token do link e do código, validade, tentativas, uso | uma por matrícula aprovada; 7 dias, 5 tentativas, uso único |
| `SigningKey` | chave **pública** e `keyId` | a privada nunca vai para o banco |
| `VerificationLog` | cada consulta ao `/verify` | IP só com hash |

```mermaid
erDiagram
  User ||--o{ Enrollment : tem
  Trail ||--o{ Module : contém
  Module ||--o{ Lesson : contém
  Trail ||--o{ Enrollment : recebe
  Trail ||--o{ Question : banco
  Enrollment ||--o{ LessonProgress : registra
  Enrollment ||--o{ ComprehensionCheck : registra
  Enrollment ||--o{ Assessment : "1 por tipo"
  Enrollment ||--o{ IntegrityEvent : sinais
  Enrollment ||--o| Certificate : emite
  Assessment ||--o{ AssessmentAnswer : prova
  Assessment ||--o| PracticalSubmission : prático
  Assessment ||--o{ InterviewTurn : entrevista
  Enrollment ||--o| CertificateRelease : liberação
  Certificate ||--o{ VerificationLog : consultas
  SigningKey ||--o{ Certificate : assina
```

## 4. Jornada

```mermaid
flowchart LR
  A[Cadastro] --> B[Escolhe 1 trilha]
  B --> C[Fundamentos<br/>3 aulas + checagens]
  C --> D[Nível 1<br/>3 aulas + checagens]
  D --> E[Prova]
  E --> F[Desafio prático]
  F --> G[Entrevista]
  G --> H{Nota}
  H -- aprovado --> L[Link + código<br/>de liberação]
  L --> I[Certificado assinado]
  H -- reprovado --> B
  I --> J[/verify público/]
```

## 5. Regras de negócio

### Matrícula e trilhas
1. O aluno escolhe **uma** trilha. Uma segunda matrícula ativa é recusada **pelo banco** (409 na API).
2. Uma matrícula `FAILED` não bloqueia uma nova. Refazer **começa do zero**.

### Aulas
3. Aula concluída: o vídeo foi assistido em pelo menos 80% (ou o texto foi marcado como lido) **e** há uma checagem de entendimento avaliada.
4. O "Nível 1" libera quando todas as aulas de "Fundamentos" estão concluídas **e** a média das checagens é ≥ 3.
5. A prova só abre com **todas** as aulas da trilha concluídas.

### Avaliações
6. **Prova:** 10 questões da variante do aluno (4 fáceis, 4 médias, 2 difíceis). O gabarito **nunca** vai ao navegador. Enviar duas vezes → recusado.
7. **Prático:** só depois da prova, com repositório público. A IA avalia 5 critérios (0–5) definidos na `rubrica.md` da trilha.
8. **Entrevista:** só depois do prático. São 5 perguntas sobre o código entregue, cada resposta avaliada em 3 critérios (0–5). Se a resposta não bate com o código, gera um sinal `inconsistency`.
9. Uma nota abaixo do mínimo numa etapa **não trava** as seguintes. O resultado sai no final.

### Pontuação

| Etapa | Pontos | Mínimo | Como vira nota |
|---|---|---|---|
| Prova | 20 | 10 | acertos / 10 × 20 |
| Desafio prático | 30 | 15 | soma da rubrica / 25 × 30 |
| Entrevista | 35 | 17,5 | soma das rubricas / 75 × 35 |
| Acompanhamento | 15 | 7,5 | 7,5 × aulas concluídas + 7,5 × média das checagens / 5 |

10. Total ≥ 70 = **Aprovado**; ≥ 85 = **Distinção**. Abaixo do mínimo em **qualquer** etapa = **reprovado**, mesmo com total ≥ 70.

### Integridade

| Sinal | Severidade |
|---|---|
| `paste` | < 50 caracteres baixa · < 300 média · ≥ 300 alta |
| `tab_blur` | < 10 s baixa · < 60 s média · ≥ 60 s alta |
| `fast_typing` (≥ 200 caracteres em < 1 s, sem colar) | média |
| `inconsistency` | média |

11. Pontos: baixa 1, média 3, alta 5. Soma ≤ 3 = **Alta**; ≤ 12 = **Média**; acima disso, **Baixa**.
12. A severidade é sempre calculada no servidor. **Nenhum sinal reprova sozinho.**

### Certificado e verificação
13. **Não há e-mail.** Na aprovação, a matrícula vai para `APPROVED` e o aluno recebe, **uma única vez**, um link e um código de liberação.
14. O certificado só é criado quando o **próprio aluno, logado**, abre o link e digita o código. Vale por 7 dias, aceita até 5 tentativas erradas e é de uso único. Perdeu ou expirou? Gera um novo link e código (os antigos deixam de valer).
15. É um certificado por matrícula. Liberar de novo não duplica. O banco guarda só os hashes do link e do código.
16. O conteúdo assinado é exatamente: `code, holder, trail, level, score{total, exam, practical, interview, tracking}, integrity, issuedAt, keyId`.
17. `/verify` mostra: válido ou revogado (com motivo), nome, trilha, nível, nota por etapa, integridade, data, repositório + commit, habilidades e, **só com consentimento**, 2 trechos da entrevista.
18. `/verify` **nunca** mostra e-mail nem IDs internos. Cada consulta é registrada.
19. Só um admin revoga, e sempre com motivo.

### Acesso
20. O aluno só vê as próprias matrículas e avaliações. Um recurso de outro aluno responde 404.
21. **Recuperação de senha sem e-mail:** o cadastro mostra, uma vez, um código de recuperação. Com e-mail + código o aluno define uma senha nova e recebe **outro código** (o usado deixa de valer). 5 erros seguidos bloqueiam a recuperação por 15 minutos. Perdeu o código: logado, gera um novo com a senha; sem acesso, um admin gera um código (nunca define a senha). Trocar a senha derruba as sessões abertas.

## 6. Estados

| Entidade | Transições permitidas |
|---|---|
| Matrícula | `IN_PROGRESS → ASSESSING → APPROVED → CERTIFIED → REVOKED` · `ASSESSING → FAILED` |
| Avaliação | `PENDING → IN_PROGRESS / AWAITING_AI` · `IN_PROGRESS ⇄ AWAITING_AI` · `→ COMPLETED` · `AWAITING_AI → FAILED_AI → AWAITING_AI` (retry) |
| Checagem | `PENDING → DONE` · `PENDING → FAILED_AI` |

## 7. Trilhas

| Trilha | Fundamentos | Nível 1 | Desafio prático | Foco da entrevista |
|---|---|---|---|---|
| **Full Stack Engineer** | HTTP e REST · Autenticação e sessões · Banco relacional | Segurança web (OWASP) · Testes · Escala | API REST com autenticação + tela que consome a API | arquitetura, segurança, escala |
| **AI Engineer** | LLMs: tokens e custo · Prompting e saída estruturada · Embeddings | RAG · Avaliação e alucinação · Agentes e guardrails | pipeline RAG ou agente com avaliação | chunking, alucinação, custo por token |
| **Data Engineer** | Modelagem · SQL analítico · Qualidade de dados | ETL/ELT e idempotência · Incrementais e orquestração · Observabilidade | ETL de um CSV sujo para o Postgres | modelagem, idempotência, qualidade |
