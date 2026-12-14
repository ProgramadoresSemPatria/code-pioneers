-- Snapshot do código do prático ({ sha, files: [{ path, content }] }), lido uma vez e reaproveitado pela entrevista (#46).
-- Reversão: ALTER TABLE "PracticalSubmission" DROP COLUMN "codeSnapshot";
ALTER TABLE "PracticalSubmission" ADD COLUMN "codeSnapshot" JSONB;
