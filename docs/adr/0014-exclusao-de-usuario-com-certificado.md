# 0013 — Exclusão de usuário com matrícula ou certificado (`onDelete: Restrict`)

- **Status:** aceita · 2026-12-09

## Contexto
A tabela `Certificate` referencia `Enrollment` com `onDelete: Restrict`, mas `Enrollment.user` estava inicialmente com `onDelete: Cascade`. Se um `User` fosse excluído no banco, o cascade tentaria apagar `Enrollment` e quebraria ou inviabilizaria a verificação pública em `/verify`, onde o certificado precisa continuar íntegro e verificável (ADR 0006).

Ao mesmo tempo, a LGPD garante ao titular o direito de solicitar exclusão ou anonimização dos seus dados pessoais.

## Decisão
- `Enrollment.user` usa `onDelete: Restrict` no schema e na migration, impedindo a exclusão física de um `User` que possua matrículas (e, por consequência, certificados).
- Quando um aluno solicitar exclusão de conta (LGPD):
  - **Padrão (manter certificado verificável):** anonimizar os dados pessoais em `User` (nome, e-mail e `passwordHash`), preservando o registro referenciado por `Enrollment`/`Certificate` para não quebrar `/verify`.
  - **Quando o aluno não quiser o nome exposto no certificado:** revogar o certificado (registrando o motivo da revogação) além de anonimizar a conta.

## Alternativas consideradas
- **Manter `onDelete: Cascade` em `Enrollment.user`:** arrisca perda de histórico de avaliações/matrículas e falha de integridade quando existe `Certificate` (`Restrict`), além de poder quebrar `/verify`.
- **Desnormalizar totalmente o titular no certificado e permitir `DELETE` em `User`:** exige duplicar e manter consistência de dados entre tabelas e dificulta auditoria de matrículas e revogações.

## Consequências
- `DELETE` direto em `User` com matrícula falha no banco (`P2003`), protegendo `/verify` e a trilha de auditoria.
- Qualquer fluxo futuro de exclusão de conta deve implementar anonimização (e opcionalmente revogação do certificado) em vez de `user.delete`.
