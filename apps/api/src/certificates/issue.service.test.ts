import { generateKeyPairSync } from 'node:crypto';
import { evidenceHash } from '@cp/shared/evidence';
import { isValidPublicCode } from '@cp/shared/public-code';
import { describe, expect, it } from 'vitest';
import type { Prisma } from '../prisma/prisma';
import { buildCertificatePayload } from './build-payload';
import { issueCertificate } from './issue.service';
import { publicKeyFromPrivate, verifyPayload } from './signing';

function createEd25519PrivatePem(): string {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function createFakeIssueTx(overrides?: {
  status?: 'APPROVED' | 'IN_PROGRESS' | 'CERTIFIED';
  scores?: { exam: number; practical: number; interview: number };
  integritySeverities?: Array<'LOW' | 'MED' | 'HIGH'>;
  collidePublicCodeChecks?: number;
  shareEvidence?: boolean;
}) {
  const scores = overrides?.scores ?? { exam: 18, practical: 26, interview: 31 };
  let enrollmentStatus: string = overrides?.status ?? 'APPROVED';
  let savedCert: Record<string, unknown> | null = null;
  let remainingCollisions = overrides?.collidePublicCodeChecks ?? 0;
  let publicCodeChecks = 0;
  const signingKeys = new Map<string, { keyId: string; publicKey: string; active: boolean }>();

  const tx = {
    certificate: {
      findUnique: ({ where }: { where: { enrollmentId?: string; publicCode?: string } }) => {
        if (where.publicCode !== undefined) {
          publicCodeChecks += 1;
          if (remainingCollisions > 0) {
            remainingCollisions -= 1;
            return Promise.resolve({ id: 'existing-other' });
          }
          return Promise.resolve(null);
        }
        return Promise.resolve(savedCert);
      },
      create: ({ data }: { data: Record<string, unknown> }) => {
        savedCert = { id: 'cert-1', revokedReason: null, expiresAt: null, ...data };
        return Promise.resolve(savedCert);
      },
    },
    enrollment: {
      findUnique: () =>
        Promise.resolve({
          id: 'enr-1',
          status: enrollmentStatus,
          user: { name: 'Ana Silva' },
          trail: { id: 'trail-1', slug: 'full-stack-engineer' },
          shareEvidence: overrides?.shareEvidence ?? true,
          assessments: [
            { type: 'EXAM', status: 'COMPLETED', score: scores.exam },
            {
              type: 'PRACTICAL',
              status: 'COMPLETED',
              score: scores.practical,
              practicalSubmission: {
                repoUrl: 'https://github.com/ana/projeto',
                commitSha: 'abc1234',
                aiReview: { skills: ['node', 'sql'] },
              },
            },
            {
              type: 'INTERVIEW',
              status: 'COMPLETED',
              score: scores.interview,
              interviewTurns: [
                { turnNo: 1, speaker: 'AI', text: 'Por que X?', rubricScores: null },
                { turnNo: 2, speaker: 'CANDIDATE', text: 'Porque Y.', rubricScores: { rubric: { a: 3 } } },
              ],
            },
          ],
          lessonProgress: [{ completedAt: new Date() }, { completedAt: new Date() }],
          comprehensionChecks: [
            { lessonId: 'l1', aiLevel: 4 },
            { lessonId: 'l2', aiLevel: 5 },
          ],
        }),
      update: ({ data }: { data: { status: string } }) => {
        enrollmentStatus = data.status;
        return Promise.resolve({ id: 'enr-1', status: enrollmentStatus });
      },
    },
    integrityEvent: {
      findMany: () =>
        Promise.resolve(
          (overrides?.integritySeverities ?? []).map((severity) => ({ severity })),
        ),
    },
    lesson: {
      count: () => Promise.resolve(2),
    },
    signingKey: {
      findUnique: (args: { where: { keyId: string } }) => {
        const existing = signingKeys.get(args.where.keyId);
        return Promise.resolve(
          existing ? { publicKey: existing.publicKey, active: existing.active, retiredAt: null } : null,
        );
      },
      createMany: (args: { data: { keyId: string; publicKey: string; active: boolean }[] }) => {
        for (const row of args.data) {
          if (!signingKeys.has(row.keyId)) signingKeys.set(row.keyId, { ...row });
        }
        return Promise.resolve({ count: args.data.length });
      },
      update: (args: { where: { keyId: string }; data: { active: boolean } }) => {
        const row = signingKeys.get(args.where.keyId);
        if (row) row.active = args.data.active;
        return Promise.resolve(row);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    getStatus: () => enrollmentStatus,
    getCert: () => savedCert,
    getPublicCodeChecks: () => publicCodeChecks,
    signingKeys,
  };
}

describe('issueCertificate', () => {
  it('emite certificado VALID assinado com Ed25519 e transiciona matrícula APPROVED -> CERTIFIED', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const keyId = 'key-2026-01';
    const issuedAt = new Date('2026-12-12T03:00:00.000Z');
    const fake = createFakeIssueTx();

    const cert = await issueCertificate(fake.tx, 'enr-1', {
      privateKeyPem,
      keyId,
      now: issuedAt,
    });

    expect(fake.getStatus()).toBe('CERTIFIED');
    expect(cert.status).toBe('VALID');
    expect(cert.level).toBe('DISTINCTION');
    expect(cert.integrityLevel).toBe('high');
    expect(isValidPublicCode(cert.publicCode)).toBe(true);
    expect(cert.publicCode.startsWith('TLFS26-')).toBe(true);

    const expectedHash = await evidenceHash({
      repoUrl: 'https://github.com/ana/projeto',
      commitSha: 'abc1234',
      skills: ['node', 'sql'],
      interviewExcerpts: [{ question: 'Por que X?', answer: 'Porque Y.' }],
    });
    const payload = buildCertificatePayload({
      code: cert.publicCode,
      holder: 'Ana Silva',
      trail: 'full-stack-engineer',
      level: 'distinction',
      breakdown: cert.scoreBreakdown as {
        exam: number;
        practical: number;
        interview: number;
        tracking: number;
      },
      total: cert.finalScore,
      integrity: cert.integrityLevel as 'high' | 'medium' | 'low',
      issuedAt,
      evidenceHash: expectedHash,
      keyId,
    });

    expect(verifyPayload(payload, cert.signature, publicKeyFromPrivate(privateKeyPem))).toBe(true);
    expect(fake.signingKeys.get(keyId)?.publicKey).toBe(publicKeyFromPrivate(privateKeyPem));
  });

  it('sem shareEvidence o hash cobre trechos vazios (mesma regra do /verify)', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const keyId = 'key-2026-01';
    const issuedAt = new Date('2026-12-12T03:00:00.000Z');
    const fake = createFakeIssueTx({ shareEvidence: false });
    const cert = await issueCertificate(fake.tx, 'enr-1', { privateKeyPem, keyId, now: issuedAt });
    const payload = buildCertificatePayload({
      code: cert.publicCode,
      holder: 'Ana Silva',
      trail: 'full-stack-engineer',
      level: 'distinction',
      breakdown: cert.scoreBreakdown as { exam: number; practical: number; interview: number; tracking: number },
      total: cert.finalScore,
      integrity: cert.integrityLevel as 'high' | 'medium' | 'low',
      issuedAt,
      evidenceHash: await evidenceHash({
        repoUrl: 'https://github.com/ana/projeto',
        commitSha: 'abc1234',
        skills: ['node', 'sql'],
        interviewExcerpts: [],
      }),
      keyId,
    });
    expect(verifyPayload(payload, cert.signature, publicKeyFromPrivate(privateKeyPem))).toBe(true);
  });

  it('é idempotente: se já existe certificado para a matrícula, devolve o mesmo sem recriar', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const fake = createFakeIssueTx();

    const first = await issueCertificate(fake.tx, 'enr-1', {
      privateKeyPem,
      keyId: 'key-2026-01',
    });
    const second = await issueCertificate(fake.tx, 'enr-1', {
      privateKeyPem,
      keyId: 'key-2026-01',
    });

    expect(second.publicCode).toBe(first.publicCode);
    expect(second.signature).toBe(first.signature);
  });

  it('verifica unicidade do publicCode antes do create e tenta novo código em colisão sem abortar tx', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const fake = createFakeIssueTx({ collidePublicCodeChecks: 2 });

    const cert = await issueCertificate(fake.tx, 'enr-1', {
      privateKeyPem,
      keyId: 'key-2026-01',
    });

    expect(fake.getPublicCodeChecks()).toBe(3);
    expect(isValidPublicCode(cert.publicCode)).toBe(true);
    expect(fake.getStatus()).toBe('CERTIFIED');
  });

  it('recusa emitir se a matrícula não estiver APPROVED (via assertTransition)', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const fake = createFakeIssueTx({ status: 'IN_PROGRESS' });

    await expect(
      issueCertificate(fake.tx, 'enr-1', { privateKeyPem, keyId: 'key-2026-01' }),
    ).rejects.toThrow();
  });
});
