import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { releaseViewSchema, type ReleaseViewDto } from '@cp/shared/dto/result';
import { CROCKFORD } from '@cp/shared/public-code';
import { resolvePublicWebUrl } from '../common/configure-app';
import { AppError } from '../common/errors';
import { IntegrityService } from '../integrity/integrity.service';
import { Prisma } from '@prisma/client';
import { PrismaClient } from '../prisma/prisma';
import { issueCertificate, type IssueCertificateOptions } from './issue.service';

/** Só existe em memória, na resposta ao aluno: nunca é gravado no banco (ADR 0010). */
export type ReleaseView = ReleaseViewDto;

export interface ReleaseTx {
  certificateRelease: {
    upsert(args: {
      where: { enrollmentId: string };
      create: {
        enrollmentId: string;
        tokenHash: string;
        codeHash: string;
        expiresAt: Date;
        attempts: number;
        usedAt: null;
      };
      update: {
        tokenHash: string;
        codeHash: string;
        expiresAt: Date;
        attempts: number;
        usedAt: null;
      };
    }): Promise<unknown>;
  };
}

export interface CreateReleaseOptions {
  now?: Date;
  publicWebUrl?: string;
}

const RELEASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const CODE_LEN = 12;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashesEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Normaliza o código de liberação (12 chars Crockford); tolera caixa, espaços, hífens e O/I/L. */
export function normalizeReleaseCode(input: string): string | null {
  if (typeof input !== 'string' || input.length > 64) return null;
  if (!/^[0-9A-Za-z \t\r\n-]+$/.test(input)) return null;
  const clean = input
    .replace(/[ \t\r\n-]+/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (clean.length !== CODE_LEN) return null;
  for (const ch of clean) {
    if (!CROCKFORD.includes(ch)) return null;
  }
  return clean;
}

function generateReleaseCode(): { raw: string; formatted: string } {
  const bytes = randomBytes(CODE_LEN);
  let raw = '';
  for (let i = 0; i < CODE_LEN; i++) {
    // 256 é múltiplo de 32 → sem viés de módulo
    raw += CROCKFORD[bytes[i]! % 32]!;
  }
  return {
    raw,
    formatted: `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`,
  };
}

/**
 * Cria (ou substitui) a liberação da matrícula aprovada (ADR 0010).
 * No banco entram apenas os hashes SHA-256 do token e do código; o link e o código só existem no retorno.
 */
export async function createRelease(
  tx: ReleaseTx,
  enrollmentId: string,
  opts: CreateReleaseOptions = {},
): Promise<ReleaseView> {
  const now = opts.now ?? new Date();
  const expiresAt = new Date(now.getTime() + RELEASE_TTL_MS);
  const token = randomBytes(32).toString('base64url');
  const code = generateReleaseCode();

  const tokenHash = sha256Hex(token);
  const codeHash = sha256Hex(code.raw);

  await tx.certificateRelease.upsert({
    where: { enrollmentId },
    create: {
      enrollmentId,
      tokenHash,
      codeHash,
      expiresAt,
      attempts: 0,
      usedAt: null,
    },
    update: {
      tokenHash,
      codeHash,
      expiresAt,
      attempts: 0,
      usedAt: null,
    },
  });

  const baseUrl = (opts.publicWebUrl ?? resolvePublicWebUrl()).replace(/\/+$/, '');

  return releaseViewSchema.parse({
    url: `${baseUrl}/certificado/liberar/${token}`,
    code: code.formatted,
    expiresAt: expiresAt.toISOString(),
  });
}

/** P2002 em `Certificate.enrollmentId`: outra emissão da mesma matrícula foi confirmada primeiro. */
function isCertificateEnrollmentConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  const meta = err.meta as
    | {
        target?: unknown;
        modelName?: unknown;
        driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } };
      }
    | undefined;
  if (meta?.modelName !== undefined && meta.modelName !== 'Certificate') return false;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  if (constraint?.fields?.includes('enrollmentId')) return true;
  if (constraint?.index?.includes('enrollmentId')) return true;
  const target = meta?.target;
  const targets = Array.isArray(target) ? target : typeof target === 'string' ? [target] : [];
  return targets.some((t) => typeof t === 'string' && t.includes('enrollmentId'));
}

const certificateAlreadyIssued = (): AppError =>
  new AppError(
    409,
    'CERTIFICATE_ALREADY_ISSUED',
    'O certificado desta matrícula já foi emitido. Atualize a página para ver o seu certificado.',
  );

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.');
const expiredError = (): AppError =>
  new AppError(410, 'RELEASE_EXPIRED', 'Este link de liberação expirou. Gere um novo link.');
const lockedError = (): AppError =>
  new AppError(410, 'RELEASE_LOCKED', 'Limite de tentativas atingido. Gere um novo link.');
const invalidCodeError = (attempts: number): AppError =>
  new AppError(422, 'INVALID_RELEASE_CODE', 'Código de liberação inválido.', {
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - attempts),
  });

@Injectable()
export class ReleaseService {
  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Optional() @Inject(IntegrityService) private readonly integrity?: IntegrityService,
  ) {}

  /**
   * Resgata a liberação (link + código) do próprio aluno logado e emite o certificado na hora.
   * Idempotente se já usada; 404 para token inexistente ou de outro aluno.
   */
  async redeem(
    userId: string,
    token: string,
    code: string,
    opts: IssueCertificateOptions = {},
  ): Promise<{ code: string }> {
    const tokenHash = sha256Hex(token);
    const release = await this.prisma.certificateRelease.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        enrollmentId: true,
        codeHash: true,
        expiresAt: true,
        attempts: true,
        usedAt: true,
        enrollment: {
          select: {
            userId: true,
            certificate: { select: { publicCode: true } },
          },
        },
      },
    });

    if (!release || release.enrollment.userId !== userId) {
      throw notFound();
    }

    if (release.usedAt !== null) {
      if (release.enrollment.certificate) {
        return { code: release.enrollment.certificate.publicCode };
      }
      throw new AppError(409, 'RELEASE_ALREADY_USED', 'Esta liberação já foi utilizada.');
    }

    const now = opts.now ?? new Date();
    if (release.expiresAt.getTime() <= now.getTime()) {
      throw expiredError();
    }

    if (release.attempts >= MAX_ATTEMPTS) {
      throw lockedError();
    }

    const normalized = normalizeReleaseCode(code);
    const candidateHash = sha256Hex(normalized ?? '');
    if (!normalized || !hashesEqual(candidateHash, release.codeHash)) {
      const updated = await this.prisma.certificateRelease.update({
        where: { id: release.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      if (updated.attempts >= MAX_ATTEMPTS) {
        throw lockedError();
      }
      throw invalidCodeError(updated.attempts);
    }

    try {
      return await this.redeemInTransaction(release, now, opts);
    } catch (err) {
      // Capturado FORA do $transaction: o P2002 já abortou a transação (rollback), então não há mais nada a fazer nela.
      if (isCertificateEnrollmentConflict(err)) throw certificateAlreadyIssued();
      throw err;
    }
  }

  private redeemInTransaction(
    release: { id: string; enrollmentId: string },
    now: Date,
    opts: IssueCertificateOptions,
  ): Promise<{ code: string }> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.certificateRelease.updateMany({
        where: {
          id: release.id,
          usedAt: null,
          attempts: { lt: MAX_ATTEMPTS },
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (count === 0) {
        const latest = await tx.certificateRelease.findUnique({
          where: { id: release.id },
          select: {
            usedAt: true,
            attempts: true,
            expiresAt: true,
            enrollment: { select: { certificate: { select: { publicCode: true } } } },
          },
        });
        if (latest?.usedAt && latest.enrollment.certificate) {
          return { code: latest.enrollment.certificate.publicCode };
        }
        if (latest && latest.expiresAt.getTime() <= now.getTime()) throw expiredError();
        if (latest && latest.attempts >= MAX_ATTEMPTS) throw lockedError();
        throw notFound();
      }

      const cert = await issueCertificate(tx, release.enrollmentId, {
        ...opts,
        now,
        integrity: opts.integrity ?? this.integrity,
      });
      return { code: cert.publicCode };
    });
  }

  /** Gera uma nova liberação para matrícula `APPROVED` do próprio aluno (invalida a anterior). */
  async regenerate(
    userId: string,
    enrollmentId: string,
    opts: CreateReleaseOptions = {},
  ): Promise<ReleaseView> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, userId },
      select: { id: true, status: true },
    });
    if (!enrollment) throw notFound();
    if (enrollment.status !== 'APPROVED') {
      throw new AppError(
        409,
        'ENROLLMENT_NOT_APPROVED',
        'Só é possível gerar uma nova liberação para matrículas aprovadas.',
      );
    }
    return createRelease(this.prisma, enrollment.id, opts);
  }
}
