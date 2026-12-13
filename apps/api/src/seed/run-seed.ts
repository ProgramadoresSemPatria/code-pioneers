import argon2 from 'argon2';
import { registerSchema } from '@cp/shared/dto/auth';
import { ContentService } from '../content/content.service';
import { createPrismaClient, type PrismaClient } from '../prisma/prisma';

export interface SeedOptions {
  prisma?: PrismaClient;
  content?: ContentService;
  adminEmail?: string;
  adminPassword?: string;
  /** 'throw' (padrão): e-mail do admin pertence a não-ADMIN e o seed falha. 'warn': só loga e segue. */
  adminConflict?: 'throw' | 'warn';
}

export async function runSeed(options: SeedOptions = {}): Promise<void> {
  const ownsClient = options.prisma === undefined;
  const prisma = options.prisma ?? createPrismaClient();
  const content = options.content ?? new ContentService();

  try {
    const slugs = [...content.listTrailSlugs()].sort();

    for (const slug of slugs) {
      const { manifest, questions } = content.loadTrail(slug);

      await prisma.$transaction(async (tx) => {
        const trail = await tx.trail.upsert({
          where: { slug: manifest.slug },
          update: {
            name: manifest.name,
            description: manifest.description,
            passingScore: 70,
          },
          create: {
            slug: manifest.slug,
            name: manifest.name,
            description: manifest.description,
            passingScore: 70,
          },
        });

        const sortedModules = [...manifest.modules].sort((a, b) => a.position - b.position);
        const moduleIdByKey = new Map<string, string>();
        const currentModuleKeys: string[] = [];
        const currentLessonKeys: string[] = [];
        let previousModuleId: string | null = null;

        for (const mod of sortedModules) {
          const stableModuleKey = `${manifest.slug}:${mod.key}`;
          currentModuleKeys.push(stableModuleKey);
          const unlockRequiresModuleId = mod.position > 1 ? previousModuleId : null;
          const unlockMinScore = mod.unlockMinScore ?? null;

          const savedModule: { id: string } = await tx.module.upsert({
            where: { key: stableModuleKey },
            update: {
              trailId: trail.id,
              title: mod.title,
              position: mod.position,
              unlockRequiresModuleId,
              unlockMinScore,
              archivedAt: null,
            },
            create: {
              key: stableModuleKey,
              trailId: trail.id,
              title: mod.title,
              position: mod.position,
              unlockRequiresModuleId,
              unlockMinScore,
            },
            select: { id: true },
          });

          moduleIdByKey.set(mod.key, savedModule.id);
          previousModuleId = savedModule.id;

          for (const [index, lesson] of mod.lessons.entries()) {
            const stableLessonKey = `${manifest.slug}:${lesson.key}`;
            currentLessonKeys.push(stableLessonKey);
            await tx.lesson.upsert({
              where: { key: stableLessonKey },
              update: {
                moduleId: savedModule.id,
                title: lesson.title,
                type: lesson.type,
                contentUrl: lesson.contentUrl ?? null,
                durationSec: lesson.durationSec,
                position: index + 1,
                archivedAt: null,
              },
              create: {
                key: stableLessonKey,
                moduleId: savedModule.id,
                title: lesson.title,
                type: lesson.type,
                contentUrl: lesson.contentUrl ?? null,
                durationSec: lesson.durationSec,
                position: index + 1,
              },
            });
          }
        }

        // ADR 0023: aula e módulo que saíram do trail.json são arquivados, nunca apagados (o
        // `onDelete: Cascade` levaria `LessonProgress` e `ComprehensionCheck` dos alunos junto).
        // Só marca os que ainda estão ativos, para preservar a data do primeiro arquivamento.
        const archivedAt = new Date();
        await tx.lesson.updateMany({
          where: {
            module: { trailId: trail.id },
            key: { notIn: currentLessonKeys },
            archivedAt: null,
          },
          data: { archivedAt },
        });

        await tx.module.updateMany({
          where: {
            trailId: trail.id,
            key: { notIn: currentModuleKeys },
            archivedAt: null,
          },
          data: { archivedAt },
        });

        const reviewedQuestions = (questions?.questions ?? []).filter((q) => q.reviewed);

        // Trava: conteúdo sem nenhuma questão revisada para uma trilha que hoje tem (ex.:
        // questoes.json ausente) rebaixaria o banco inteiro. Lança dentro da transação (rollback).
        if (reviewedQuestions.length === 0) {
          const existing = await tx.question.count({
            where: { trailId: trail.id, reviewed: true },
          });
          if (existing > 0) {
            throw new Error(
              `db:seed: a trilha "${manifest.slug}" tem ${existing} questões revisadas no banco, mas o conteúdo não tem nenhuma (questoes.json ausente ou vazio?); seed abortado para não rebaixá-las.`,
            );
          }
        }
        const reviewedQuestionKeys: string[] = [];

        for (const q of reviewedQuestions) {
          const stableQuestionKey = `${manifest.slug}:${q.key}`;
          reviewedQuestionKeys.push(stableQuestionKey);
          const moduleId = moduleIdByKey.get(q.moduleKey) ?? null;

          await tx.question.upsert({
            where: { key: stableQuestionKey },
            update: {
              trailId: trail.id,
              moduleId,
              difficulty: q.difficulty,
              statement: q.statement,
              options: q.options,
              answer: q.answer,
              source: q.source,
              reviewed: true,
            },
            create: {
              key: stableQuestionKey,
              trailId: trail.id,
              moduleId,
              difficulty: q.difficulty,
              statement: q.statement,
              options: q.options,
              answer: q.answer,
              source: q.source,
              reviewed: true,
            },
          });
        }

        // Rebaixa questões que deixaram de constar como reviewed: true (sem apagar para preservar FKs).
        await tx.question.updateMany({
          where: {
            trailId: trail.id,
            reviewed: true,
            key: { notIn: reviewedQuestionKeys },
          },
          data: { reviewed: false },
        });
      });
    }

    const adminEmail = (options.adminEmail ?? process.env.SEED_ADMIN_EMAIL ?? '')
      .trim()
      .toLowerCase();
    const adminPassword = options.adminPassword ?? process.env.SEED_ADMIN_PASSWORD ?? '';

    if (!adminEmail || adminPassword.length === 0) {
      console.warn(
        'db:seed: SEED_ADMIN_EMAIL ou SEED_ADMIN_PASSWORD ausente; criação do usuário admin ignorada.',
      );
    } else {
      const existing = await prisma.user.findUnique({
        where: { email: adminEmail },
        select: { id: true, role: true },
      });

      if (!existing) {
        // Mesma regra do cadastro; erro de configuração do humano, falha o seed (nunca ecoa o valor).
        if (!registerSchema.shape.password.safeParse(adminPassword).success) {
          throw new Error(
            'db:seed: SEED_ADMIN_PASSWORD inválida (use de 8 a 128 caracteres, como no cadastro).',
          );
        }
        const passwordHash = await argon2.hash(adminPassword);
        await prisma.user.create({
          data: {
            name: 'Administrador',
            email: adminEmail,
            passwordHash,
            role: 'ADMIN',
          },
        });
      } else if (existing.role !== 'ADMIN') {
        const message = `db:seed: SEED_ADMIN_EMAIL já pertence a um usuário com papel ${existing.role}; não é permitido promovê-lo a ADMIN.`;
        if (options.adminConflict === 'warn') {
          console.error(`${message} Admin não criado; seguindo o deploy.`);
        } else {
          throw new Error(message);
        }
      }
    }
  } finally {
    if (ownsClient) {
      await prisma.$disconnect();
    }
  }
}
