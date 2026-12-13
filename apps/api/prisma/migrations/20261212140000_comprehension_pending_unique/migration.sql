-- Issue #29: no máximo 1 checagem PENDING por matrícula e aula (fecha a corrida entre dois envios
-- simultâneos). Índice único PARCIAL: o Prisma não o modela por completo, então fica só aqui e no
-- comentário do schema.prisma.
--
-- Reversão manual: DROP INDEX "one_pending_check";

-- Antes do índice: se já houver mais de um PENDING na mesma matrícula+aula, só o mais novo continua.
UPDATE "ComprehensionCheck" c
SET "status" = 'FAILED_AI'
WHERE c."status" = 'PENDING'
  AND EXISTS (
    SELECT 1 FROM "ComprehensionCheck" n
    WHERE n."enrollmentId" = c."enrollmentId"
      AND n."lessonId" = c."lessonId"
      AND n."status" = 'PENDING'
      AND (n."createdAt", n."id") > (c."createdAt", c."id")
  );

-- CreateIndex
CREATE UNIQUE INDEX "one_pending_check" ON "ComprehensionCheck"("enrollmentId", "lessonId") WHERE "status" = 'PENDING';
