import { createHash } from 'node:crypto';
import { releaseViewSchema } from '@cp/shared/dto/result';
import { describe, expect, it } from 'vitest';
import { AppError } from '../common/errors';
import type { PrismaClient } from '../prisma/prisma';
import {
  createRelease,
  normalizeReleaseCode,
  ReleaseService,
  type ReleaseTx,
} from './release.service';

function createFakeReleaseTx() {
  const rows = new Map<
    string,
    {
      enrollmentId: string;
      tokenHash: string;
      codeHash: string;
      expiresAt: Date;
      attempts: number;
      usedAt: Date | null;
    }
  >();

  const tx: ReleaseTx = {
    certificateRelease: {
      upsert(args) {
        const next = { ...args.create };
        rows.set(args.where.enrollmentId, next);
        return Promise.resolve(next);
      },
    },
  };

  return { rows, tx };
}

describe('normalizeReleaseCode', () => {
  it('aceita caixa baixa, espaços, hífens e troca O/I/L por 0/1', () => {
    expect(normalizeReleaseCode('abcd-efgh-jkmn')).toBe('ABCDEFGHJKMN');
    expect(normalizeReleaseCode('oOiI lL00 1122')).toBe('001111001122');
  });

  it('recusa tamanho inválido ou caracteres fora do alfabeto', () => {
    expect(normalizeReleaseCode('ABC')).toBeNull();
    expect(normalizeReleaseCode('ABCD-EFGH-JKM!')).toBeNull();
    expect(normalizeReleaseCode('ABCD-EFGH-JKMU')).toBeNull();
  });
});

describe('createRelease', () => {
  it('gera link + código XXXX-XXXX-XXXX e grava apenas os hashes SHA-256 (nunca em claro)', async () => {
    const { rows, tx } = createFakeReleaseTx();
    const now = new Date('2026-12-12T00:00:00.000Z');

    const view = await createRelease(tx, 'enr-1', {
      now,
      publicWebUrl: 'https://cert.example',
    });

    expect(releaseViewSchema.safeParse(view).success).toBe(true);
    expect(view.url.startsWith('https://cert.example/certificado/liberar#')).toBe(true);
    expect(new URL(view.url).pathname).toBe('/certificado/liberar');
    expect(new URL(view.url).search).toBe('');
    expect(view.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(view.expiresAt).toBe('2026-12-19T00:00:00.000Z');

    const token = view.url.slice('https://cert.example/certificado/liberar#'.length);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const saved = rows.get('enr-1')!;
    expect(saved.attempts).toBe(0);
    expect(saved.usedAt).toBeNull();
    expect(saved.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(saved.codeHash).toBe(
      createHash('sha256').update(normalizeReleaseCode(view.code)!).digest('hex'),
    );
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(JSON.stringify(saved)).not.toContain(view.code);
  });

  it('substitui a liberação anterior ao gerar novamente para a mesma matrícula', async () => {
    const { rows, tx } = createFakeReleaseTx();

    const first = await createRelease(tx, 'enr-1', { publicWebUrl: 'https://cert.example' });
    const firstHash = rows.get('enr-1')!.tokenHash;

    const second = await createRelease(tx, 'enr-1', { publicWebUrl: 'https://cert.example' });
    const secondHash = rows.get('enr-1')!.tokenHash;

    expect(rows.size).toBe(1);
    expect(second.url).not.toBe(first.url);
    expect(secondHash).not.toBe(firstHash);
  });
});

describe('ReleaseService', () => {
  const token = 'a'.repeat(43);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const validCode = 'ABCD-EFGH-JKMN';
  const codeHash = createHash('sha256').update('ABCDEFGHJKMN').digest('hex');

  function makePrisma(overrides?: {
    userId?: string;
    attempts?: number;
    expiresAt?: Date;
    usedAt?: Date | null;
    publicCode?: string | null;
    enrollmentStatus?: 'APPROVED' | 'IN_PROGRESS' | 'CERTIFIED';
  }) {
    const state = {
      id: 'rel-1',
      enrollmentId: 'enr-1',
      tokenHash,
      codeHash,
      expiresAt: overrides?.expiresAt ?? new Date('2026-12-20T00:00:00.000Z'),
      attempts: overrides?.attempts ?? 0,
      usedAt: overrides?.usedAt ?? null,
      userId: overrides?.userId ?? 'user-1',
      publicCode: overrides?.publicCode ?? null,
      enrollmentStatus: overrides?.enrollmentStatus ?? 'APPROVED',
    };

    const prisma = {
      certificateRelease: {
        findUnique: ({ where }: { where: { tokenHash?: string; id?: string } }) => {
          if (where.tokenHash && where.tokenHash !== state.tokenHash) return Promise.resolve(null);
          return Promise.resolve({
            id: state.id,
            enrollmentId: state.enrollmentId,
            codeHash: state.codeHash,
            expiresAt: state.expiresAt,
            attempts: state.attempts,
            usedAt: state.usedAt,
            enrollment: {
              userId: state.userId,
              certificate: state.publicCode ? { publicCode: state.publicCode } : null,
            },
          });
        },
        update: ({ data }: { data: { attempts: { increment: number } } }) => {
          state.attempts += data.attempts.increment;
          return Promise.resolve({ attempts: state.attempts });
        },
        upsert: () => Promise.resolve(state),
      },
      enrollment: {
        findFirst: ({ where }: { where: { id: string; userId: string } }) => {
          if (where.id !== state.enrollmentId || where.userId !== state.userId) {
            return Promise.resolve(null);
          }
          return Promise.resolve({ id: state.enrollmentId, status: state.enrollmentStatus });
        },
      },
    } as unknown as PrismaClient;

    return { prisma, state };
  }

  const now = new Date('2026-12-12T00:00:00.000Z');

  it('token inexistente ou de outro aluno → 404 NOT_FOUND', async () => {
    const { prisma } = makePrisma({ userId: 'user-owner' });
    const svc = new ReleaseService(prisma);

    await expect(svc.redeem('user-other', token, validCode, { now })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(svc.redeem('user-owner', 'b'.repeat(43), validCode, { now })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('expirada → 410 RELEASE_EXPIRED', async () => {
    const { prisma } = makePrisma({ expiresAt: new Date('2026-12-11T23:59:59.000Z') });
    const svc = new ReleaseService(prisma);

    await expect(svc.redeem('user-1', token, validCode, { now })).rejects.toMatchObject({
      status: 410,
      code: 'RELEASE_EXPIRED',
    });
  });

  it('código errado → 422 e attempts + 1; 5ª tentativa errada → 410 RELEASE_LOCKED mesmo com código certo depois', async () => {
    const { prisma, state } = makePrisma();
    const svc = new ReleaseService(prisma);

    for (let i = 1; i <= 4; i++) {
      const err = await svc.redeem('user-1', token, '0000-0000-0000', { now }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ status: 422, code: 'INVALID_RELEASE_CODE' });
      expect(state.attempts).toBe(i);
    }

    await expect(svc.redeem('user-1', token, '0000-0000-0000', { now })).rejects.toMatchObject({
      status: 410,
      code: 'RELEASE_LOCKED',
    });
    expect(state.attempts).toBe(5);

    // Mesmo com o código correto depois do bloqueio, segue 410 RELEASE_LOCKED
    await expect(svc.redeem('user-1', token, validCode, { now })).rejects.toMatchObject({
      status: 410,
      code: 'RELEASE_LOCKED',
    });
  });

  it('liberação já usada devolve o mesmo código público (idempotente)', async () => {
    const { prisma } = makePrisma({
      usedAt: new Date('2026-12-12T00:00:00.000Z'),
      publicCode: 'TLFS26-4K9M-2P7Q-8R3T',
    });
    const svc = new ReleaseService(prisma);

    expect(await svc.redeem('user-1', token, validCode, { now })).toEqual({
      code: 'TLFS26-4K9M-2P7Q-8R3T',
    });
  });

  it('regenerate: 404 para outro aluno, 409 se matrícula não APPROVED, 201 se APPROVED', async () => {
    const { prisma: otherPrisma } = makePrisma({ userId: 'owner' });
    await expect(new ReleaseService(otherPrisma).regenerate('other', 'enr-1')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });

    const { prisma: notApproved } = makePrisma({ enrollmentStatus: 'IN_PROGRESS' });
    await expect(new ReleaseService(notApproved).regenerate('user-1', 'enr-1')).rejects.toMatchObject({
      status: 409,
      code: 'ENROLLMENT_NOT_APPROVED',
    });

    const { prisma: approved } = makePrisma({ enrollmentStatus: 'APPROVED' });
    const view = await new ReleaseService(approved).regenerate('user-1', 'enr-1', {
      publicWebUrl: 'https://cert.example',
    });
    expect(releaseViewSchema.safeParse(view).success).toBe(true);
  });
});
