-- ADR 0022: um registro por envio do desafio prático, para o teto diário de envios.
-- Reversão: DROP TABLE "PracticalAttempt";
CREATE TABLE "PracticalAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticalAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PracticalAttempt_userId_createdAt_idx" ON "PracticalAttempt"("userId", "createdAt");

ALTER TABLE "PracticalAttempt" ADD CONSTRAINT "PracticalAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PracticalAttempt" ADD CONSTRAINT "PracticalAttempt_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
