import { randomBytes } from 'node:crypto';
import { codePrefix, generatePublicCode, trailSlugSchema } from '@cp/shared/public-code';
import { computeFinalScore, computeTrackingScore } from '@cp/shared/score';
import { assertTransition } from '@cp/shared/transitions';
import { Prisma } from '@prisma/client';
import { AppError } from '../common/errors';
import { IntegrityService } from '../integrity/integrity.service';
import type { Certificate, PrismaClient } from '../prisma/prisma';
import { buildCertificatePayload } from './build-payload';
import { signPayload } from './signing';
import { ensureSigningKey } from './signing-key';

const MAX_CODE_ATTEMPTS = 5;

export interface IssueCertificateOptions {
  privateKeyPem?: string;
  keyId?: string;
  now?: Date;
  integrity?: Pick<IntegrityService, 'integrityLevelFor'>;
}

function isUniqueViolationOn(err: unknown, field: 'publicCode' | 'enrollmentId'): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
    return false;
  }
  const meta = err.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } } }
    | undefined;
  const fields = meta?.driverAdapterError?.cause?.constraint?.fields;
  if (fields?.includes(field)) return true;
  const target = meta?.target;
  const targets = Array.isArray(target) ? target : typeof target === 'string' ? [target] : [];
  return targets.includes(field);
}

/**
 * Emite e assina o certificado (Ed25519) para uma matrícula `APPROVED`, transicionando-a para
 * `CERTIFIED` na mesma transação (ADR 0006 e ADR 0010). Idempotente por matrícula.
 */
export async function issueCertificate(
  tx: Prisma.TransactionClient,
  enrollmentId: string,
  opts: IssueCertificateOptions = {},
): Promise<Certificate> {
  const existing = await tx.certificate.findUnique({ where: { enrollmentId } });
  if (existing) return existing;

  const enrollment = await tx.enrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      user: { select: { name: true } },
      trail: { select: { id: true, slug: true } },
      assessments: { select: { type: true, status: true, score: true } },
      lessonProgress: { select: { completedAt: true } },
      comprehensionChecks: {
        where: { status: 'DONE' },
        orderBy: { createdAt: 'desc' },
        select: { lessonId: true, aiLevel: true },
      },
    },
  });
  if (!enrollment) {
    throw new AppError(404, 'NOT_FOUND', 'Matrícula não encontrada.');
  }

  assertTransition('enrollment', enrollment.status, 'CERTIFIED');

  const scoreOf = (type: 'EXAM' | 'PRACTICAL' | 'INTERVIEW'): number => {
    const a = enrollment.assessments.find((item) => item.type === type);
    if (!a || a.status !== 'COMPLETED' || typeof a.score !== 'number') {
      throw new AppError(409, 'ASSESSMENTS_PENDING', 'Todas as avaliações precisam estar concluídas.');
    }
    return a.score;
  };

  const totalLessons = await tx.lesson.count({
    where: { module: { trailId: enrollment.trail.id } },
  });
  const completedLessons = Math.min(
    enrollment.lessonProgress.filter((p) => p.completedAt !== null).length,
    totalLessons,
  );
  const latestDoneLevel = new Map<string, number>();
  for (const check of enrollment.comprehensionChecks) {
    if (check.aiLevel !== null && !latestDoneLevel.has(check.lessonId)) {
      latestDoneLevel.set(check.lessonId, check.aiLevel);
    }
  }
  const doneLevels = [...latestDoneLevel.values()];
  const avgAiLevel =
    doneLevels.length > 0 ? doneLevels.reduce((a, b) => a + b, 0) / doneLevels.length : 0;

  const breakdown = {
    exam: scoreOf('EXAM'),
    practical: scoreOf('PRACTICAL'),
    interview: scoreOf('INTERVIEW'),
    tracking: computeTrackingScore({ completedLessons, totalLessons, avgAiLevel }),
  };

  const { total, level } = computeFinalScore(breakdown);
  if (!level) {
    throw new AppError(
      409,
      'ENROLLMENT_NOT_APPROVED',
      'A matrícula não atinge os critérios mínimos para certificação.',
    );
  }

  const integrityService = opts.integrity ?? new IntegrityService(tx as unknown as PrismaClient);
  const integrity = await integrityService.integrityLevelFor(enrollment.id, tx);

  const privateKeyPem = opts.privateKeyPem ?? process.env.CERT_SIGNING_PRIVATE_KEY;
  const keyId = opts.keyId ?? process.env.CERT_SIGNING_KEY_ID;
  if (!privateKeyPem || !keyId) {
    throw new Error('CERT_SIGNING_PRIVATE_KEY e CERT_SIGNING_KEY_ID são obrigatórias para emitir certificado');
  }

  await ensureSigningKey(tx, privateKeyPem, keyId);

  const issuedAt = opts.now ?? new Date();
  const trailSlug = trailSlugSchema.parse(enrollment.trail.slug);
  const prefix = codePrefix(trailSlug, issuedAt);
  const dbLevel = level === 'distinction' ? 'DISTINCTION' : 'APPROVED';

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const publicCode = generatePublicCode(prefix, randomBytes);
    const payload = buildCertificatePayload({
      code: publicCode,
      holder: enrollment.user.name,
      trail: trailSlug,
      level,
      breakdown,
      total,
      integrity,
      issuedAt,
      keyId,
    });
    const { signature, payloadHash } = signPayload(payload, privateKeyPem);

    try {
      const certificate = await tx.certificate.create({
        data: {
          enrollmentId: enrollment.id,
          publicCode,
          finalScore: total,
          level: dbLevel,
          scoreBreakdown: breakdown,
          integrityLevel: integrity,
          payloadHash,
          signature,
          keyId,
          status: 'VALID',
          issuedAt,
        },
      });
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { status: 'CERTIFIED' },
      });
      return certificate;
    } catch (err) {
      if (isUniqueViolationOn(err, 'publicCode')) continue;
      if (isUniqueViolationOn(err, 'enrollmentId')) {
        const concurrent = await tx.certificate.findUnique({ where: { enrollmentId } });
        if (concurrent) return concurrent;
      }
      throw err;
    }
  }

  throw new Error('Falha ao gerar código público único após múltiplas tentativas');
}
