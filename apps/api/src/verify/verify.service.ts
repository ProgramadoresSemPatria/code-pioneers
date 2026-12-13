import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { verifyResponseSchema, type VerifyResponse } from '@cp/shared/dto/verify';
import { normalizePublicCode, trailSlugSchema } from '@cp/shared/public-code';
import { scoreBreakdownSchema } from '@cp/shared/score';
import type { VerificationMethod } from '@prisma/client';
import { buildCertificatePayload } from '../certificates/build-payload';
import { verifyPayload } from '../certificates/signing';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';

const MAX_USER_AGENT_LEN = 512;
const integrityLevelSchema = z.enum(['high', 'medium', 'low']);

export const verifyCodeParamSchema = z.string().min(1).max(64);
export const verifyMethodQuerySchema = z.enum(['qr', 'link', 'code']).optional();
export type VerifyMethodQuery = z.infer<typeof verifyMethodQuerySchema>;

const METHOD_MAP: Record<NonNullable<VerifyMethodQuery>, VerificationMethod> = {
  qr: 'QR',
  link: 'LINK',
  code: 'CODE',
};

const aiReviewSkillsSchema = z.object({
  skills: z.array(z.string()).optional(),
});

function extractSkills(aiReview: unknown): string[] {
  const parsed = aiReviewSkillsSchema.safeParse(aiReview);
  return parsed.success && parsed.data.skills ? parsed.data.skills : [];
}

function sumRubric(rubricScores: unknown): number {
  if (!rubricScores || typeof rubricScores !== 'object') return 0;
  const obj = rubricScores as Record<string, unknown>;
  const target =
    obj.rubric && typeof obj.rubric === 'object' ? (obj.rubric as Record<string, unknown>) : obj;
  let sum = 0;
  for (const val of Object.values(target)) {
    if (typeof val === 'number' && Number.isFinite(val)) sum += val;
  }
  return sum;
}

interface TurnLike {
  turnNo: number;
  speaker: 'AI' | 'CANDIDATE';
  text: string;
  rubricScores: unknown;
}

function selectInterviewExcerpts(
  turns: readonly TurnLike[],
): { question: string; answer: string }[] {
  const pairs: { turnNo: number; score: number; question: string; answer: string }[] = [];
  let lastAiText: string | null = null;
  for (const turn of turns) {
    if (turn.speaker === 'AI') {
      lastAiText = turn.text;
    } else if (turn.speaker === 'CANDIDATE' && lastAiText !== null) {
      pairs.push({
        turnNo: turn.turnNo,
        score: sumRubric(turn.rubricScores),
        question: lastAiText,
        answer: turn.text,
      });
      lastAiText = null;
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.turnNo - b.turnNo);
  return pairs.slice(0, 2).map(({ question, answer }) => ({ question, answer }));
}

function hashIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT ?? '';
  return createHash('sha256').update(`${ip}${salt}`, 'utf8').digest('hex');
}

@Injectable()
export class VerifyService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async verify(
    rawCode: string,
    queryMethod: VerifyMethodQuery,
    meta: { ip: string; userAgent: string },
  ): Promise<VerifyResponse> {
    const codeCheck = verifyCodeParamSchema.safeParse(rawCode);
    const publicCode = codeCheck.success ? normalizePublicCode(codeCheck.data) : null;
    if (!publicCode) {
      throw new AppError(400, 'INVALID_CODE', 'Código de certificado inválido.');
    }

    const cert = await this.prisma.certificate.findUnique({
      where: { publicCode },
      select: {
        id: true,
        publicCode: true,
        status: true,
        revokedReason: true,
        finalScore: true,
        level: true,
        scoreBreakdown: true,
        integrityLevel: true,
        signature: true,
        keyId: true,
        issuedAt: true,
        signingKey: { select: { publicKey: true } },
        enrollment: {
          select: {
            shareEvidence: true,
            user: { select: { name: true } },
            trail: { select: { slug: true } },
            assessments: {
              where: { type: { in: ['PRACTICAL', 'INTERVIEW'] } },
              select: {
                type: true,
                practicalSubmission: {
                  select: { repoUrl: true, commitSha: true, aiReview: true },
                },
                interviewTurns: {
                  orderBy: { turnNo: 'asc' },
                  select: { turnNo: true, speaker: true, text: true, rubricScores: true },
                },
              },
            },
          },
        },
      },
    });

    if (!cert) {
      throw new AppError(404, 'NOT_FOUND', 'Certificado não encontrado.');
    }

    const payload = buildCertificatePayload({
      code: cert.publicCode,
      holder: cert.enrollment.user.name,
      trail: trailSlugSchema.parse(cert.enrollment.trail.slug),
      level: cert.level === 'DISTINCTION' ? 'distinction' : 'approved',
      breakdown: scoreBreakdownSchema.parse(cert.scoreBreakdown),
      total: cert.finalScore,
      integrity: integrityLevelSchema.parse(cert.integrityLevel),
      issuedAt: cert.issuedAt,
      keyId: cert.keyId,
    });
    const signatureValid = verifyPayload(payload, cert.signature, cert.signingKey.publicKey);

    const practical = cert.enrollment.assessments.find((a) => a.type === 'PRACTICAL');
    const interview = cert.enrollment.assessments.find((a) => a.type === 'INTERVIEW');

    const method: VerificationMethod = queryMethod ? METHOD_MAP[queryMethod] : 'CODE';
    await this.prisma.verificationLog.create({
      data: {
        certificateId: cert.id,
        method,
        ipHash: hashIp(meta.ip),
        userAgent: meta.userAgent.slice(0, MAX_USER_AGENT_LEN),
      },
    });
    const verificationsCount = await this.prisma.verificationLog.count({
      where: { certificateId: cert.id },
    });

    return verifyResponseSchema.parse({
      status: cert.status,
      revokedReason: cert.revokedReason,
      payload,
      signature: cert.signature,
      keyId: cert.keyId,
      signatureValid,
      evidence: {
        repoUrl: practical?.practicalSubmission?.repoUrl ?? '',
        commitSha: practical?.practicalSubmission?.commitSha ?? '',
        skills: extractSkills(practical?.practicalSubmission?.aiReview),
        interviewExcerpts: cert.enrollment.shareEvidence
          ? selectInterviewExcerpts(interview?.interviewTurns ?? [])
          : [],
      },
      verificationsCount,
    });
  }
}
