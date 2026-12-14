-- Aposentadoria de chave (ADR 0028): quando a chave deixou de assinar. NULL = nunca aposentada.
-- Reversão: ALTER TABLE "SigningKey" DROP COLUMN "retiredAt";
ALTER TABLE "SigningKey" ADD COLUMN "retiredAt" TIMESTAMP(3);
