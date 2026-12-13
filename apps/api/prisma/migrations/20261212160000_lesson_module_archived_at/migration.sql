-- Issue #10 / ADR 0023: o seed arquiva aula e módulo removidos do trail.json em vez de apagar.
-- Reversão: ALTER TABLE "Lesson" DROP COLUMN "archivedAt"; ALTER TABLE "Module" DROP COLUMN "archivedAt";
ALTER TABLE "Module" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "Lesson" ADD COLUMN "archivedAt" TIMESTAMP(3);
