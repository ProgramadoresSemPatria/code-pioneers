# Produto

## Problema
Uma prova sozinha não prova quase nada: dá para colar ou pedir a resposta a uma IA. Empresas recebem certificados que não sabem se podem confiar.

## Proposta
**Um certificado que se defende sozinho.** Cada etapa confere a anterior. O aluno entrega código e depois o defende numa entrevista com IA: quem copiou não consegue explicar as decisões. O certificado sai assinado, e qualquer pessoa verifica em `/verify/:code`, com evidências do que o aluno sabe e não só de *que* passou.

## Para quem
- **Aluno:** quer provar competência numa das 3 trilhas.
- **Empresa / recrutador:** recebe o link ou o QR e confere validade, nota, integridade e evidências.
- **Jurados do hackathon:** fazem o papel da empresa na demo.

## Trilhas (o aluno escolhe **uma**, garantido no banco)
| Trilha | Desafio prático | Na entrevista, a IA pergunta sobre… |
|---|---|---|
| Full Stack Engineer | API REST com autenticação + tela que consome a API | arquitetura, segurança, escala |
| AI Engineer | pipeline RAG ou agente com avaliação de respostas | chunking, alucinação, custo por token |
| Data Engineer | ETL que limpa um CSV sujo e carrega no Postgres | modelagem, idempotência, qualidade de dados |

As **três trilhas são completas no MVP**: 2 módulos × 3 aulas, 20 questões revisadas e um desafio próprio cada (ADR 0009, onde estão os títulos dos módulos e das aulas). Toda aula tem Objetivo, Explicação, Exemplo, Armadilhas comuns, a pergunta "Explique com suas palavras" e um Resumo que serve de referência para a IA avaliar a explicação do aluno.

## Jornada
`cadastro` → **escolhe 1 trilha** → aulas com checagem de entendimento (IA dá nível 1–5) → libera o módulo seguinte → **prova** com variante única → **desafio prático** (repositório no GitHub + code review da IA) → **entrevista sobre o próprio código** → nota com mínimo por etapa → **link + código de liberação** → **certificado assinado** (PDF + QR) → **página de verificação com evidências**.

## Pontuação (ADR 0002)
| Etapa | Pontos | Mínimo |
|---|---|---|
| Prova | 20 | 10 |
| Desafio prático | 30 | 15 |
| Entrevista com IA | 35 | 17,5 |
| Acompanhamento (aulas + checagens) | 15 | 7,5 |

≥ 70 **Aprovado** · ≥ 85 **Distinção**. Abaixo do mínimo em qualquer etapa reprova. Quem reprova pode se matricular de novo, começando do zero.

## Integridade (ADR 0005)
Colagem, saída da aba, digitação anormal e inconsistência entre a fala e o código viram **sinais**, somados num nível Alta / Média / Baixa que aparece no certificado. Nenhum sinal reprova sozinho.

## O que a página de verificação mostra
Válido ou revogado (com motivo), nome, trilha, nível, nota por etapa, integridade, data, repositório + commit, habilidades comprovadas e, com consentimento do aluno, 2 trechos da entrevista. Mostra também "Assinatura verificada no seu navegador" e o número de verificações.

## Escopo
- **MVP (demo):** as 3 trilhas com 2 módulos × 3 aulas cada, prova com variante, desafio prático leve, entrevista em texto, certificado liberado pelo aluno com link + código, com código público + QR + Ed25519 + PDF (sem e-mail), `/verify` com assinatura.
- **Depois:** ver `backlog.md` (voz, testes via GitHub Actions, similaridade, Open Badges / LinkedIn, painel de verificações, mais módulos por trilha).

## Sucesso na demo
1. A jornada completa roda ao vivo em menos de 10 minutos (conta de demo pré-avaliada como plano B).
2. O QR do PDF, escaneado no celular de um jurado, abre `/verify` e mostra "Válido" com a assinatura confirmada no navegador.
3. Um certificado adulterado no banco aparece como "Assinatura inválida".
4. Uma segunda matrícula ativa é recusada pelo banco.
