-- Issue #28: retrato imutável da variante da prova (questões sorteadas, ordem das alternativas,
-- gabarito, enunciado e alternativas originais). Nulo nas provas abertas antes desta migration.
--
-- Reversão manual: ALTER TABLE "Assessment" DROP COLUMN "variantSnapshot";

-- AlterTable
ALTER TABLE "Assessment" ADD COLUMN "variantSnapshot" JSONB;
