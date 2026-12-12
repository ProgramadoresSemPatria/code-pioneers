import { generateKeyPairSync } from 'node:crypto';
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
}) {
  const scores = overrides?.scores ?? { exam: 18, practical: 26, interview: 31 };
  let enrollmentStatus: string = overrides?.status ?? 'APPROVED';
  let savedCert: Record<string, unknown> | null = null;
  const signingKeys = new Map<string, { keyId: string; publicKey: string; active: boolean }>();

  const tx = {
    certificate: {
      findUnique: () => Promise.resolve(savedCert),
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
          assessments: [
            { type: 'EXAM', status: 'COMPLETED', score: scores.exam },
            { type: 'PRACTICAL', status: 'COMPLETED', score: scores.practical },
            { type: 'INTERVIEW', status: 'COMPLETED', score: scores.interview },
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
      upsert: (args: {
        where: { keyId: string };
        create: { keyId: string; publicKey: string; active: boolean };
        update: { publicKey: string; active: boolean };
      }) => {
        const next = { ...args.create };
        signingKeys.set(args.where.keyId, next);
        return Promise.resolve(next);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    getStatus: () => enrollmentStatus,
    getCert: () => savedCert,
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
      keyId,
    });

    expect(verifyPayload(payload, cert.signature, publicKeyFromPrivate(privateKeyPem))).toBe(true);
    expect(fake.signingKeys.get(keyId)?.publicKey).toBe(publicKeyFromPrivate(privateKeyPem));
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

  it('recusa emitir se a matrícula não estiver APPROVED (via assertTransition)', async () => {
    const privateKeyPem = createEd25519PrivatePem();
    const fake = createFakeIssueTx({ status: 'IN_PROGRESS' });

    await expect(
      issueCertificate(fake.tx, 'enr-1', { privateKeyPem, keyId: 'key-2026-01' }),
    ).rejects.toThrow();
  });
});
