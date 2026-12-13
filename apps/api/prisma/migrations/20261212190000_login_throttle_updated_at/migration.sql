-- Faxina periódica (ADR 0021): última atividade da linha de atraso de login.
-- Reversão: DROP INDEX "LoginThrottle_updatedAt_idx"; ALTER TABLE "LoginThrottle" DROP COLUMN "updatedAt";
ALTER TABLE "LoginThrottle" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "LoginThrottle_updatedAt_idx" ON "LoginThrottle"("updatedAt");
