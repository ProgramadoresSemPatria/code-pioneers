import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import { certKeysSchema, verifyResponseSchema } from '@cp/shared/dto/verify';
import { canonicalize } from '@cp/shared/canonical-json';
import { evidenceHash } from '@cp/shared/evidence';
import { codePrefix, generatePublicCode } from '@cp/shared/public-code';
import { AppModule } from '../src/app.module';
import { buildCertificatePayload } from '../src/certificates/build-payload';
import { buildEvidenceHash, EVIDENCE_ASSESSMENTS_SELECT } from '../src/certificates/evidence';
import { publicKeyFromPrivate, signPayload, verifyPayload } from '../src/certificates/signing';
import { configureApp } from '../src/common/configure-app';
import {
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const { privateKey } = generateKeyPairSync('ed25519');
const PRIVATE_KEY_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const PUBLIC_KEY_B64URL = publicKeyFromPrivate(PRIVATE_KEY_PEM);
const KEY_ID = 'verify-test-key-v1';

let seq = 0;
const nextIp = (): string => `10.18.${(seq >> 8) & 255}.${++seq & 255}`;

describe('GET /verify/:code (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();

  beforeAll(async () => {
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
  });

  const call = (path: string, ip = nextIp()) =>
    request(http).get(path).set('X-Forwarded-For', ip);

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  async function seedSignedCertificate(opts: { shareEvidence?: boolean; withZeroInBody?: boolean } = {}) {
    const user = await createUser({ name: 'Maria Oliveira' });
    const enrollment = await createEnrollment({
      userId: user.id,
      trail: 'full-stack-engineer',
      status: 'CERTIFIED',
    });
    if (opts.shareEvidence) {
      await prisma.enrollment.update({
        where: { id: enrollment.id },
        data: { shareEvidence: true },
      });
    }

    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createPracticalWithReview(enrollment.id);
    const interview = await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    // 3 perguntas + 3 respostas com somas de rubrica distintas: 6, 15, 12 → top 2 = Q2 (15) e Q3 (12)
    await prisma.interviewTurn.createMany({
      data: [
        { assessmentId: interview.id, turnNo: 1, speaker: 'AI', text: 'Pergunta 1 sobre rotas?' },
        {
          assessmentId: interview.id,
          turnNo: 2,
          speaker: 'CANDIDATE',
          text: 'Resposta 1 básica.',
          rubricScores: { understanding: 2, reasoning: 2, depth: 2 },
        },
        { assessmentId: interview.id, turnNo: 3, speaker: 'AI', text: 'Pergunta 2 sobre índice parcial?' },
        {
          assessmentId: interview.id,
          turnNo: 4,
          speaker: 'CANDIDATE',
          text: 'Resposta 2 excelente sobre índice parcial.',
          rubricScores: { understanding: 5, reasoning: 5, depth: 5 },
        },
        { assessmentId: interview.id, turnNo: 5, speaker: 'AI', text: 'Pergunta 3 sobre transações?' },
        {
          assessmentId: interview.id,
          turnNo: 6,
          speaker: 'CANDIDATE',
          text: 'Resposta 3 sólida sobre atomicidade.',
          rubricScores: { understanding: 4, reasoning: 4, depth: 4 },
        },
      ],
    });

    await prisma.signingKey.upsert({
      where: { keyId: KEY_ID },
      update: { publicKey: PUBLIC_KEY_B64URL, active: true },
      create: { keyId: KEY_ID, publicKey: PUBLIC_KEY_B64URL, active: true },
    });

    const issuedAt = new Date('2026-12-12T15:00:00.000Z');
    const prefix = codePrefix('full-stack-engineer', issuedAt);
    const bytes = opts.withZeroInBody
      ? new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) // primeiro símbolo do corpo é '0'
      : randomBytes(11);
    const publicCode = generatePublicCode(prefix, () => bytes);

    const breakdown = { exam: 18, practical: 24, interview: 31, tracking: 13 };
    const total = 86;
    const source = await prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollment.id },
      select: { shareEvidence: true, assessments: EVIDENCE_ASSESSMENTS_SELECT },
    });
    const payload = buildCertificatePayload({
      code: publicCode,
      holder: user.name,
      trail: 'full-stack-engineer',
      level: 'distinction',
      breakdown,
      total,
      integrity: 'high',
      issuedAt,
      evidenceHash: await buildEvidenceHash(source),
      keyId: KEY_ID,
    });
    const { signature, payloadHash } = signPayload(payload, PRIVATE_KEY_PEM);

    const cert = await prisma.certificate.create({
      data: {
        enrollmentId: enrollment.id,
        publicCode,
        finalScore: total,
        level: 'DISTINCTION',
        scoreBreakdown: breakdown,
        integrityLevel: 'high',
        payloadHash,
        signature,
        keyId: KEY_ID,
        status: 'VALID',
        issuedAt,
      },
    });

    return { cert, user, enrollment, publicCode, payload };
  }

  it('rota é pública e código em minúsculas, sem hífens e com O no lugar de 0 encontra o certificado (Foco 3)', async () => {
    const { publicCode, enrollment } = await seedSignedCertificate({ withZeroInBody: true });
    // Corpo começa com '0' (logo após o prefixo TLFS26-): troca '0' por 'O', remove hífens e passa para minúsculas
    const [prefix, ...rest] = publicCode.split('-');
    const typed = `${prefix}${rest.join('').replace('0', 'O')}`.toLowerCase();

    const res = await call(`/verify/${typed}`).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');

    const body = verifyResponseSchema.parse(res.body);
    expect(body.status).toBe('VALID');
    expect(body.revokedReason).toBeNull();
    expect(body.signatureValid).toBe(true);
    expect(body.payload.code).toBe(publicCode);
    expect(body.payload.holder).toBe('Maria Oliveira');
    expect(body.payload.level).toBe('distinction');
    expect(body.evidence.repoUrl).toBe('https://github.com/example/practical-solution');
    expect(body.evidence.commitSha).toBe('0123456789abcdef0123456789abcdef01234567');
    expect(body.evidence.skills).toEqual(['REST', 'PostgreSQL', 'TypeScript']);
    expect(body.verificationsCount).toBe(1);

    // evidenceHash assinado = sha256 do JSON canônico das evidências devolvidas (ADR 0028)
    expect(body.payload.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.payload.evidenceHash).toBe(await evidenceHash(body.evidence));
    expect(body.payload.evidenceHash).toBe(
      createHash('sha256')
        .update(canonicalize(body.evidence), 'utf8')
        .digest('hex'),
    );

    // Nunca vaza e-mail nem IDs internos (Foco 5)
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('@');
    expect(raw).not.toContain(enrollment.id);
    expect(raw).not.toContain('"id"');
  });

  it('evidência alterada no banco depois da emissão invalida a assinatura (o hash cobre as evidências)', async () => {
    const { publicCode, enrollment } = await seedSignedCertificate({ shareEvidence: true });
    const ok = verifyResponseSchema.parse((await call(`/verify/${publicCode}`).expect(200)).body);
    expect(ok.signatureValid).toBe(true);
    expect(ok.payload.evidenceHash).toBe(await evidenceHash(ok.evidence));

    const practical = await prisma.assessment.findFirstOrThrow({
      where: { enrollmentId: enrollment.id, type: 'PRACTICAL' },
    });
    await prisma.practicalSubmission.update({
      where: { assessmentId: practical.id },
      data: { commitSha: 'f'.repeat(40) },
    });
    const tampered = verifyResponseSchema.parse((await call(`/verify/${publicCode}`).expect(200)).body);
    expect(tampered.evidence.commitSha).toBe('f'.repeat(40));
    expect(tampered.payload.evidenceHash).not.toBe(ok.payload.evidenceHash);
    expect(tampered.signatureValid).toBe(false);
  });

  it('chave aposentada DEPOIS da emissão: certificado continua válido; aposentada ANTES (ou no instante): signatureValid=false', async () => {
    const { publicCode } = await seedSignedCertificate(); // issuedAt = 2026-12-12T15:00:00.000Z
    await prisma.signingKey.update({
      where: { keyId: KEY_ID },
      data: { active: false, retiredAt: new Date('2026-12-13T10:00:00.000Z') },
    });
    const after = verifyResponseSchema.parse((await call(`/verify/${publicCode}`).expect(200)).body);
    expect(after.signatureValid).toBe(true);

    for (const retiredAt of ['2026-12-12T15:00:00.000Z', '2026-12-12T09:00:00.000Z']) {
      await prisma.signingKey.update({ where: { keyId: KEY_ID }, data: { retiredAt: new Date(retiredAt) } });
      const before = verifyResponseSchema.parse((await call(`/verify/${publicCode}`).expect(200)).body);
      expect(before.signatureValid).toBe(false);
      expect(before.status).toBe('VALID');
    }
  });

  it('código com dígito verificador errado ou formato inválido → 400 INVALID_CODE', async () => {
    const { publicCode } = await seedSignedCertificate();
    // Troca o último caractere (dígito verificador)
    const last = publicCode.slice(-1);
    const badCheck = publicCode.slice(0, -1) + (last === 'A' ? 'B' : 'A');

    const r1 = await call(`/verify/${badCheck}`).expect(400);
    expect(errorCode(r1)).toBe('INVALID_CODE');

    const r2 = await call('/verify/codigo-invalido').expect(400);
    expect(errorCode(r2)).toBe('INVALID_CODE');

    const r3 = await call(`/verify/${'A'.repeat(65)}`).expect(400);
    expect(errorCode(r3)).toBe('INVALID_CODE');
  });

  it('código com formato e verificador válidos mas inexistente no banco → 404 NOT_FOUND', async () => {
    const missingCode = generatePublicCode('TLFS26', () => randomBytes(11));
    const res = await call(`/verify/${missingCode}`).expect(404);
    expect(errorCode(res)).toBe('NOT_FOUND');
  });

  it('payload adulterado direto no banco → 200 com signatureValid: false (Foco 3)', async () => {
    const { publicCode } = await seedSignedCertificate();
    await prisma.certificate.update({
      where: { publicCode },
      data: {
        finalScore: 99,
        scoreBreakdown: { exam: 20, practical: 30, interview: 35, tracking: 14 },
      },
    });

    const res = await call(`/verify/${publicCode}`).expect(200);
    const body = verifyResponseSchema.parse(res.body);
    expect(body.signatureValid).toBe(false);
    expect(body.payload.score.total).toBe(99);
  });

  it('evidence.interviewExcerpts: vazio sem shareEvidence; com shareEvidence traz top 2 por soma de rubrica sem rubricScores', async () => {
    const withoutShare = await seedSignedCertificate({ shareEvidence: false });
    const r1 = await call(`/verify/${withoutShare.publicCode}`).expect(200);
    const b1 = verifyResponseSchema.parse(r1.body);
    expect(b1.evidence.interviewExcerpts).toEqual([]);

    const withShare = await seedSignedCertificate({ shareEvidence: true });
    const r2 = await call(`/verify/${withShare.publicCode}`).expect(200);
    const b2 = verifyResponseSchema.parse(r2.body);
    expect(b2.evidence.interviewExcerpts).toEqual([
      {
        question: 'Pergunta 2 sobre índice parcial?',
        answer: 'Resposta 2 excelente sobre índice parcial.',
      },
      {
        question: 'Pergunta 3 sobre transações?',
        answer: 'Resposta 3 sólida sobre atomicidade.',
      },
    ]);
    expect(JSON.stringify(r2.body)).not.toContain('rubricScores');
  });

  it('?m=qr grava VerificationLog com method QR, ipHash (nunca IP puro) e userAgent truncado; sem ?m usa CODE', async () => {
    const { cert, publicCode } = await seedSignedCertificate();
    const clientIp = '203.0.113.42';
    const longUa = 'Mozilla/5.0 ' + 'x'.repeat(600);

    const r1 = await call(`/verify/${publicCode}?m=qr`, clientIp)
      .set('User-Agent', longUa)
      .expect(200);
    expect(verifyResponseSchema.parse(r1.body).verificationsCount).toBe(1);

    const r2 = await call(`/verify/${publicCode}`, clientIp)
      .set('User-Agent', 'ShortAgent/1.0')
      .expect(200);
    expect(verifyResponseSchema.parse(r2.body).verificationsCount).toBe(2);

    const logs = await prisma.verificationLog.findMany({
      where: { certificateId: cert.id },
      orderBy: { verifiedAt: 'asc' },
    });
    expect(logs).toHaveLength(2);
    expect(logs[0]!.method).toBe('QR');
    expect(logs[1]!.method).toBe('CODE');
    expect(logs[0]!.userAgent.length).toBeLessThanOrEqual(512);
    expect(logs[0]!.ipHash).not.toContain(clientIp);

    const salt = process.env.IP_HASH_SALT ?? '';
    const expectedHash = createHash('sha256').update(`${clientIp}${salt}`).digest('hex');
    // Em testes sem TRUST_PROXY, Express pode usar req.ip (127.0.0.1 / ::ffff:127.0.0.1) em vez de X-Forwarded-For;
    // valida que é SHA-256 hex de 64 chars e nunca contém o IP puro.
    expect(logs[0]!.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(logs[0]!.ipHash).not.toContain('127.0.0.1');
    // Quando TRUST_PROXY estiver ativo, bate exatamente com expectedHash
    if (process.env.TRUST_PROXY) {
      expect(logs[0]!.ipHash).toBe(expectedHash);
    }
  });

  it('parâmetro ?m inválido → 400 VALIDATION_ERROR', async () => {
    const { publicCode } = await seedSignedCertificate();
    const res = await call(`/verify/${publicCode}?m=invalid`).expect(400);
    expect(errorCode(res)).toBe('VALIDATION_ERROR');
  });

  it('throttle de 60 req/min por IP → 61ª requisição responde 429', async () => {
    const { publicCode } = await seedSignedCertificate();
    const throttleIp = nextIp();
    for (let i = 0; i < 60; i++) {
      await call(`/verify/${publicCode}`, throttleIp).expect(200);
    }
    const over = await call(`/verify/${publicCode}`, throttleIp).expect(429);
    expect(errorCode(over)).toBe('TOO_MANY_REQUESTS');
  });

  describe('GET /.well-known/cert-keys.json', () => {
    it('pública, devolve chaves ativas e inativas no schema certKeysSchema e verifica a assinatura', async () => {
      const { payload, cert } = await seedSignedCertificate();
      const { privateKey: oldKey } = generateKeyPairSync('ed25519');
      const oldPem = oldKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const oldPub = publicKeyFromPrivate(oldPem);
      await prisma.signingKey.create({
        data: {
          keyId: 'old-rotated-key-v0',
          publicKey: oldPub,
          active: false,
          retiredAt: new Date('2026-12-13T10:00:00.000Z'),
        },
      });

      const res = await call('/.well-known/cert-keys.json').expect(200);
      const body = certKeysSchema.parse(res.body);
      expect(body.keys).toHaveLength(2);
      expect(body.keys).toEqual(
        expect.arrayContaining([
          { keyId: KEY_ID, alg: 'Ed25519', publicKey: PUBLIC_KEY_B64URL, active: true, retiredAt: null },
          {
            keyId: 'old-rotated-key-v0',
            alg: 'Ed25519',
            publicKey: oldPub,
            active: false,
            retiredAt: '2026-12-13T10:00:00.000Z',
          },
        ]),
      );
      expect(JSON.stringify(res.body)).not.toContain('PRIVATE KEY');

      const published = body.keys.find((k) => k.keyId === cert.keyId)!;
      expect(verifyPayload(payload, cert.signature, published.publicKey)).toBe(true);
    });
  });

  describe('GET /certificates/:code/pdf', () => {
    const binaryParser = (
      res: request.Response,
      cb: (err: Error | null, body: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      res.on('end', () => cb(null, Buffer.concat(chunks)));
      res.on('error', (err: Error) => cb(err, Buffer.alloc(0)));
    };

    it('pública, gera PDF determinístico com %PDF, código público e aceita código sem hífens', async () => {
      const { publicCode } = await seedSignedCertificate({ withZeroInBody: true });
      const [prefix, ...rest] = publicCode.split('-');
      const typed = `${prefix}${rest.join('').replace('0', 'O')}`.toLowerCase();

      const r1 = await call(`/certificates/${typed}/pdf`)
        .buffer(true)
        .parse(binaryParser)
        .expect(200);
      expect(r1.headers['content-type']).toMatch(/^application\/pdf/);
      expect(r1.headers['x-content-type-options']).toBe('nosniff');
      expect(r1.headers['cache-control']).toBe('no-store');
      expect(r1.headers['content-disposition']).toContain(publicCode);

      const buf1 = r1.body as Buffer;
      expect(buf1.subarray(0, 4).toString('ascii')).toBe('%PDF');
      const doc1 = await PDFDocument.load(buf1);
      expect(doc1.getTitle()).toContain(publicCode);
      expect(doc1.getSubject()).toBe(publicCode);
      expect(doc1.getSubject()).not.toContain('REVOGADO');

      const r2 = await call(`/certificates/${publicCode}/pdf`)
        .buffer(true)
        .parse(binaryParser)
        .expect(200);
      expect(Buffer.compare(buf1, r2.body as Buffer)).toBe(0);
    });

    it('certificado REVOKED gera PDF contendo a marcação REVOGADO', async () => {
      const { publicCode } = await seedSignedCertificate();
      await prisma.certificate.update({
        where: { publicCode },
        data: { status: 'REVOKED', revokedReason: 'Fraude comprovada' },
      });

      const res = await call(`/certificates/${publicCode}/pdf`)
        .buffer(true)
        .parse(binaryParser)
        .expect(200);
      const buf = res.body as Buffer;
      expect(buf.subarray(0, 4).toString('ascii')).toBe('%PDF');
      const doc = await PDFDocument.load(buf);
      expect(doc.getSubject()).toContain('REVOGADO');
    });

    it('código inválido → 400 INVALID_CODE; código válido inexistente → 404 NOT_FOUND', async () => {
      const r1 = await call('/certificates/invalido/pdf').expect(400);
      expect(errorCode(r1)).toBe('INVALID_CODE');

      const missing = generatePublicCode('TLFS26', () => randomBytes(11));
      const r2 = await call(`/certificates/${missing}/pdf`).expect(404);
      expect(errorCode(r2)).toBe('NOT_FOUND');
    });

    it('throttle de 20 req/min por IP → 21ª requisição responde 429', async () => {
      const { publicCode } = await seedSignedCertificate();
      const throttleIp = nextIp();
      for (let i = 0; i < 20; i++) {
        await call(`/certificates/${publicCode}/pdf`, throttleIp)
          .buffer(true)
          .parse(binaryParser)
          .expect(200);
      }
      const over = await call(`/certificates/${publicCode}/pdf`, throttleIp).expect(429);
      expect(errorCode(over)).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('POST /admin/certificates/:code/revoke', () => {
    const cookieFor = async (userId: string, role: 'STUDENT' | 'ADMIN'): Promise<string> => {
      const token = await app
        .get(JwtService)
        .signAsync({ sub: userId, role, sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
      return `cp_session=${token}`;
    };

    const postRevoke = (path: string, cookie?: string, ip = nextIp()) => {
      const r = request(http).post(path).set('X-Forwarded-For', ip);
      return cookie ? r.set('Cookie', cookie) : r;
    };

    it('sem sessão → 401; logado como STUDENT → 403 (Foco 5)', async () => {
      const { publicCode } = await seedSignedCertificate();
      const student = await createUser({ role: 'STUDENT' });
      const studentCookie = await cookieFor(student.id, 'STUDENT');

      const unauth = await postRevoke(`/admin/certificates/${publicCode}/revoke`)
        .send({ reason: 'Plágio confirmado na auditoria' })
        .expect(401);
      expect(errorCode(unauth)).toBe('UNAUTHORIZED');

      const forbidden = await postRevoke(`/admin/certificates/${publicCode}/revoke`, studentCookie)
        .send({ reason: 'Plágio confirmado na auditoria' })
        .expect(403);
      expect(errorCode(forbidden)).toBe('FORBIDDEN');
    });

    it('ADMIN com reason inválido → 400; código inválido → 400 INVALID_CODE; inexistente → 404 NOT_FOUND', async () => {
      const { publicCode } = await seedSignedCertificate();
      const admin = await createUser({ role: 'ADMIN' });
      const adminCookie = await cookieFor(admin.id, 'ADMIN');

      const shortReason = await postRevoke(`/admin/certificates/${publicCode}/revoke`, adminCookie)
        .send({ reason: 'abc' })
        .expect(400);
      expect(errorCode(shortReason)).toBe('VALIDATION_ERROR');

      const nulReason = await postRevoke(`/admin/certificates/${publicCode}/revoke`, adminCookie)
        .send({ reason: 'Motivo com nulo\u0000' })
        .expect(400);
      expect(errorCode(nulReason)).toBe('VALIDATION_ERROR');

      const badCode = await postRevoke('/admin/certificates/invalido/revoke', adminCookie)
        .send({ reason: 'Motivo válido com mais de 5 chars' })
        .expect(400);
      expect(errorCode(badCode)).toBe('INVALID_CODE');

      const missing = generatePublicCode('TLFS26', () => randomBytes(11));
      const notFound = await postRevoke(`/admin/certificates/${missing}/revoke`, adminCookie)
        .send({ reason: 'Motivo válido com mais de 5 chars' })
        .expect(404);
      expect(errorCode(notFound)).toBe('NOT_FOUND');
    });

    it('ADMIN revoga certificado e matrícula, reflete no /verify e no /pdf, e 2ª revogação → 409', async () => {
      const { publicCode, enrollment } = await seedSignedCertificate();
      const admin = await createUser({ role: 'ADMIN' });
      const adminCookie = await cookieFor(admin.id, 'ADMIN');
      const reason = 'Violação grave comprovada na revisão técnica';

      const res = await postRevoke(`/admin/certificates/${publicCode.toLowerCase()}/revoke`, adminCookie)
        .send({ reason })
        .expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({ code: publicCode, status: 'REVOKED' });

      const certDb = await prisma.certificate.findUniqueOrThrow({ where: { publicCode } });
      expect(certDb.status).toBe('REVOKED');
      expect(certDb.revokedReason).toBe(reason);

      const enrollmentDb = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
      expect(enrollmentDb.status).toBe('REVOKED');

      // /verify reflete REVOKED com motivo e assinatura continua válida (payload não foi adulterado)
      const verifyRes = await call(`/verify/${publicCode}`).expect(200);
      const verifyBody = verifyResponseSchema.parse(verifyRes.body);
      expect(verifyBody.status).toBe('REVOKED');
      expect(verifyBody.revokedReason).toBe(reason);
      expect(verifyBody.signatureValid).toBe(true);

      // /pdf passa a gerar o documento com REVOGADO
      const pdfRes = await call(`/certificates/${publicCode}/pdf`)
        .buffer(true)
        .parse((r: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
          const chunks: Buffer[] = [];
          r.on('data', (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          });
          r.on('end', () => cb(null, Buffer.concat(chunks)));
          r.on('error', (err: Error) => cb(err, Buffer.alloc(0)));
        })
        .expect(200);
      const doc = await PDFDocument.load(pdfRes.body as Buffer);
      expect(doc.getSubject()).toContain('REVOGADO');

      // Segunda revogação → 409 ALREADY_REVOKED
      const again = await postRevoke(`/admin/certificates/${publicCode}/revoke`, adminCookie)
        .send({ reason: 'Tentativa repetida de revogação' })
        .expect(409);
      expect(errorCode(again)).toBe('ALREADY_REVOKED');
    });
  });
});
