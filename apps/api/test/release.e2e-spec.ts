import { generateKeyPairSync } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, registerResponseSchema } from '@cp/shared/dto/auth';
import { releaseViewSchema } from '@cp/shared/dto/result';
import { releaseRedeemResultSchema, verifyResponseSchema } from '@cp/shared/dto/verify';
import { evidenceHash } from '@cp/shared/evidence';
import { isValidPublicCode } from '@cp/shared/public-code';
import { AppModule } from '../src/app.module';
import { buildCertificatePayload } from '../src/certificates/build-payload';
import { renderCertificatePdf } from '../src/certificates/certificate-pdf';
import { verifyPayload } from '../src/certificates/signing';
import { configureApp } from '../src/common/configure-app';
import { PrismaClient } from '../src/prisma/prisma';
import {
  completeAllLessons,
  createCompletedAssessment,
  createEnrollment,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const PASSWORD = 'senha-forte-123';
const KEY_ID = 'e2e-key-2026-01';
let seq = 0;
const nextIp = (): string => `10.17.${(seq >> 8) & 255}.${++seq & 255}`;

function createEd25519PrivatePem(): string {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function tokenFromUrl(url: string): string {
  const parts = url.split('/certificado/liberar/');
  if (parts.length !== 2 || !parts[1]) throw new Error(`URL de liberação inesperada: ${url}`);
  return parts[1];
}

describe('liberação e emissão do certificado (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();
  const originalPrivateKey = process.env.CERT_SIGNING_PRIVATE_KEY;
  const originalKeyId = process.env.CERT_SIGNING_KEY_ID;
  const originalPublicWebUrl = process.env.PUBLIC_WEB_URL;

  beforeAll(async () => {
    process.env.CERT_SIGNING_PRIVATE_KEY = createEd25519PrivatePem();
    process.env.CERT_SIGNING_KEY_ID = KEY_ID;
    process.env.PUBLIC_WEB_URL = 'https://cert.example';

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
    if (originalPrivateKey === undefined) delete process.env.CERT_SIGNING_PRIVATE_KEY;
    else process.env.CERT_SIGNING_PRIVATE_KEY = originalPrivateKey;
    if (originalKeyId === undefined) delete process.env.CERT_SIGNING_KEY_ID;
    else process.env.CERT_SIGNING_KEY_ID = originalKeyId;
    if (originalPublicWebUrl === undefined) delete process.env.PUBLIC_WEB_URL;
    else process.env.PUBLIC_WEB_URL = originalPublicWebUrl;
  });

  const call = (method: 'post', path: string, cookie?: string, ip = nextIp()) => {
    const r = request(http)[method](path).set('X-Forwarded-For', ip);
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  async function createApprovedStudent() {
    const res = await call('post', '/auth/register')
      .send({
        name: 'Ana Silva',
        email: `ana-${Math.random().toString(36).slice(2)}@example.com`,
        password: PASSWORD,
      })
      .expect(201);
    const user = registerResponseSchema.parse(res.body);
    const cookie = (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cp_session='))!
      .split(';')[0]!;

    const enrollment = await createEnrollment({ userId: user.id, status: 'APPROVED' });
    const trail = await prisma.trail.findUniqueOrThrow({ where: { slug: enrollment.trail } });
    const mod = await prisma.module.create({
      data: {
        key: `${enrollment.trail}-fund-${Math.random().toString(36).slice(2, 8)}`,
        trailId: trail.id,
        title: 'Fundamentos',
        position: 1,
        lessons: {
          create: [
            {
              key: `l1-${Math.random().toString(36).slice(2, 8)}`,
              title: 'Aula 1',
              type: 'TEXT',
              durationSec: 600,
              position: 1,
            },
          ],
        },
      },
    });
    void mod;
    await completeAllLessons(enrollment.id, 4);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 26);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    return { user, cookie, enrollment };
  }

  it('sem autenticação → 401 nas rotas de liberação', async () => {
    await call('post', '/certificates/release').send({ token: 'a'.repeat(43), code: 'ABCD-EFGH-JKMN' }).expect(401);
    await call('post', '/enrollments/enr-1/release').expect(401);
  });

  it('token e código certos → 200 { code }, certificado VALID assinado, assinatura confere e matrícula CERTIFIED', async () => {
    const { cookie, enrollment, user } = await createApprovedStudent();

    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    expect(relRes.headers['cache-control']).toBe('no-store');
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    // O banco não guarda token nem código em texto (Foco 6)
    const dbRelease = await prisma.certificateRelease.findUniqueOrThrow({
      where: { enrollmentId: enrollment.id },
    });
    expect(JSON.stringify(dbRelease)).not.toContain(token);
    expect(JSON.stringify(dbRelease)).not.toContain(release.code);
    expect(JSON.stringify(dbRelease)).not.toContain(release.code.replaceAll('-', ''));

    // Resgate aceita minúsculas e sem hífens
    const redeemRes = await call('post', '/certificates/release', cookie)
      .send({ token, code: release.code.toLowerCase().replaceAll('-', ' ') })
      .expect(200);
    expect(redeemRes.headers['cache-control']).toBe('no-store');
    const { code } = releaseRedeemResultSchema.parse(redeemRes.body);
    expect(isValidPublicCode(code)).toBe(true);

    const updatedEnrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollment.id },
    });
    expect(updatedEnrollment.status).toBe('CERTIFIED');

    const cert = await prisma.certificate.findUniqueOrThrow({
      where: { enrollmentId: enrollment.id },
    });
    expect(cert.status).toBe('VALID');
    expect(cert.publicCode).toBe(code);

    const signingKey = await prisma.signingKey.findUniqueOrThrow({ where: { keyId: cert.keyId } });
    const payload = buildCertificatePayload({
      code: cert.publicCode,
      holder: user.name,
      trail: enrollment.trail,
      level: cert.level === 'DISTINCTION' ? 'distinction' : 'approved',
      breakdown: cert.scoreBreakdown as {
        exam: number;
        practical: number;
        interview: number;
        tracking: number;
      },
      total: cert.finalScore,
      integrity: cert.integrityLevel as 'high' | 'medium' | 'low',
      issuedAt: cert.issuedAt,
      // sem submissão prática nem trechos neste cenário: evidências vazias
      evidenceHash: await evidenceHash({ repoUrl: '', commitSha: '', skills: [], interviewExcerpts: [] }),
      keyId: cert.keyId,
    });
    expect(verifyPayload(payload, cert.signature, signingKey.publicKey)).toBe(true);

    // O /verify devolve o mesmo hash e a assinatura emitida confere com ele
    const verifyRes = await request(http).get(`/verify/${code}`).set('X-Forwarded-For', '10.77.0.1').expect(200);
    const verified = verifyResponseSchema.parse(verifyRes.body);
    expect(verified.payload.evidenceHash).toBe(payload.evidenceHash);
    expect(verified.payload.evidenceHash).toBe(await evidenceHash(verified.evidence));
    expect(verified.signatureValid).toBe(true);

    // PDF determinístico a partir do payload emitido
    const pdf1 = await renderCertificatePdf({
      payload,
      trailName: 'Full Stack Engineer',
      verifyUrl: `https://cert.example/verify/${code}?m=qr`,
    });
    const pdf2 = await renderCertificatePdf({
      payload,
      trailName: 'Full Stack Engineer',
      verifyUrl: `https://cert.example/verify/${code}?m=qr`,
    });
    expect(Buffer.from(pdf1.subarray(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(Buffer.compare(pdf1, pdf2)).toBe(0);
  });

  it('422 INVALID_RELEASE_CODE informa remainingAttempts (4 ... 1) e o 5º erro bloqueia sem details', async () => {
    const { cookie, enrollment } = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const token = tokenFromUrl(releaseViewSchema.parse(relRes.body).url);

    for (const remaining of [4, 3, 2, 1]) {
      const res = await call('post', '/certificates/release', cookie)
        .send({ token, code: '0000-0000-0000' })
        .expect(422);
      expect(apiErrorSchema.parse(res.body).error.details).toEqual({ remainingAttempts: remaining });
    }

    const fifth = await call('post', '/certificates/release', cookie)
      .send({ token, code: '0000-0000-0000' })
      .expect(410);
    expect(errorCode(fifth)).toBe('RELEASE_LOCKED');
    expect((fifth.body as { error: Record<string, unknown> }).error).not.toHaveProperty('details');
  });

  it('código errado → 422 e attempts + 1; na 5ª tentativa errada → 410 RELEASE_LOCKED mesmo com o código certo', async () => {
    const { cookie, enrollment } = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    for (let i = 1; i <= 4; i++) {
      const res = await call('post', '/certificates/release', cookie)
        .send({ token, code: '0000-0000-0000' })
        .expect(422);
      expect(errorCode(res)).toBe('INVALID_RELEASE_CODE');
      const row = await prisma.certificateRelease.findUniqueOrThrow({
        where: { enrollmentId: enrollment.id },
      });
      expect(row.attempts).toBe(i);
    }

    const fifth = await call('post', '/certificates/release', cookie)
      .send({ token, code: '0000-0000-0000' })
      .expect(410);
    expect(errorCode(fifth)).toBe('RELEASE_LOCKED');

    // Mesmo com o código correto depois da 5ª falha → 410 RELEASE_LOCKED
    const afterLock = await call('post', '/certificates/release', cookie)
      .send({ token, code: release.code })
      .expect(410);
    expect(errorCode(afterLock)).toBe('RELEASE_LOCKED');
  });

  it('expirada (expiresAt no passado) → 410 RELEASE_EXPIRED', async () => {
    const { cookie, enrollment } = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    await prisma.certificateRelease.update({
      where: { enrollmentId: enrollment.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const res = await call('post', '/certificates/release', cookie)
      .send({ token, code: release.code })
      .expect(410);
    expect(errorCode(res)).toBe('RELEASE_EXPIRED');
  });

  it('token de outro aluno → 404 (igual a inexistente)', async () => {
    const a = await createApprovedStudent();
    const b = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${a.enrollment.id}/release`, a.cookie).expect(201);
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    const other = await call('post', '/certificates/release', b.cookie)
      .send({ token, code: release.code })
      .expect(404);
    const missing = await call('post', '/certificates/release', b.cookie)
      .send({ token: 'z'.repeat(43), code: release.code })
      .expect(404);
    expect(other.body).toEqual(missing.body);
    expect(errorCode(other)).toBe('NOT_FOUND');

    // Regenerar para matrícula de outro aluno → 404
    const regenOther = await call('post', `/enrollments/${a.enrollment.id}/release`, b.cookie).expect(404);
    expect(errorCode(regenOther)).toBe('NOT_FOUND');
  });

  it('liberar duas vezes (sequencial e simultâneo) → o mesmo code e 1 certificado só (Foco 4)', async () => {
    const { cookie, enrollment } = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    const [r1, r2] = await Promise.all([
      call('post', '/certificates/release', cookie).send({ token, code: release.code }),
      call('post', '/certificates/release', cookie).send({ token, code: release.code }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const code1 = releaseRedeemResultSchema.parse(r1.body).code;
    const code2 = releaseRedeemResultSchema.parse(r2.body).code;
    expect(code2).toBe(code1);

    const r3 = await call('post', '/certificates/release', cookie)
      .send({ token, code: release.code })
      .expect(200);
    expect(releaseRedeemResultSchema.parse(r3.body).code).toBe(code1);
    expect(await prisma.certificate.count({ where: { enrollmentId: enrollment.id } })).toBe(1);
  });

  it('emissão concorrente da mesma matrícula (P2002 em Certificate.enrollmentId) → 409 CERTIFICATE_ALREADY_ISSUED, não 500 (#36)', async () => {
    const { cookie, enrollment } = await createApprovedStudent();
    const relRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const release = releaseViewSchema.parse(relRes.body);
    const token = tokenFromUrl(release.url);

    // Outra liberação já gravou o certificado desta matrícula entre a checagem e o INSERT.
    await prisma.signingKey.upsert({
      where: { keyId: KEY_ID },
      update: {},
      create: { keyId: KEY_ID, publicKey: 'pub', active: true },
    });
    const existing = {
      enrollmentId: enrollment.id,
      finalScore: 80,
      level: 'APPROVED' as const,
      scoreBreakdown: { exam: 18, practical: 26, interview: 31, tracking: 4 },
      integrityLevel: 'HIGH' as const,
      payloadHash: 'h',
      signature: 's',
      keyId: KEY_ID,
      status: 'VALID' as const,
    };
    await prisma.certificate.create({ data: { ...existing, publicCode: 'TLFS26-AAAA-AAAA-AAAA' } });

    // A transação do resgate perde a corrida: o INSERT duplicado real viola a unicidade no banco.
    const spy = vi.spyOn(app.get(PrismaClient), '$transaction').mockImplementationOnce((() =>
      prisma.certificate.create({ data: { ...existing, publicCode: 'TLFS26-BBBB-BBBB-BBBB' } })));
    try {
      const res = await call('post', '/certificates/release', cookie).send({ token, code: release.code }).expect(409);
      expect(errorCode(res)).toBe('CERTIFICATE_ALREADY_ISSUED');
      expect(JSON.stringify(res.body)).not.toMatch(/P2002|prisma|enrollmentId/i);
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.certificate.count({ where: { enrollmentId: enrollment.id } })).toBe(1);
  });

  it('gerar uma nova liberação invalida a anterior: token antigo → 404 e novo funciona', async () => {
    const { cookie, enrollment } = await createApprovedStudent();

    const firstRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const first = releaseViewSchema.parse(firstRes.body);
    const firstToken = tokenFromUrl(first.url);

    const secondRes = await call('post', `/enrollments/${enrollment.id}/release`, cookie).expect(201);
    const second = releaseViewSchema.parse(secondRes.body);
    const secondToken = tokenFromUrl(second.url);

    await call('post', '/certificates/release', cookie)
      .send({ token: firstToken, code: first.code })
      .expect(404);

    const ok = await call('post', '/certificates/release', cookie)
      .send({ token: secondToken, code: second.code })
      .expect(200);
    expect(isValidPublicCode(releaseRedeemResultSchema.parse(ok.body).code)).toBe(true);
  });

  it('POST /enrollments/:id/release em matrícula não APPROVED → 409', async () => {
    const { cookie, user } = await createApprovedStudent();
    const enr = await prisma.enrollment.findFirstOrThrow({ where: { userId: user.id } });
    await prisma.enrollment.update({ where: { id: enr.id }, data: { status: 'IN_PROGRESS' } });

    const res = await call('post', `/enrollments/${enr.id}/release`, cookie).expect(409);
    expect(errorCode(res)).toBe('ENROLLMENT_NOT_APPROVED');
  });

  it('throttle: 6ª chamada em 1 minuto em POST /certificates/release → 429', async () => {
    const { cookie } = await createApprovedStudent();
    const fixedIp = nextIp();

    for (let i = 0; i < 5; i++) {
      await call('post', '/certificates/release', cookie, fixedIp)
        .send({ token: 'x'.repeat(43), code: 'ABCD-EFGH-JKMN' })
        .expect(404);
    }

    const blocked = await call('post', '/certificates/release', cookie, fixedIp)
      .send({ token: 'x'.repeat(43), code: 'ABCD-EFGH-JKMN' })
      .expect(429);
    expect(errorCode(blocked)).toBe('TOO_MANY_REQUESTS');
  });
});
