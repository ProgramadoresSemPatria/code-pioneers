import argon2 from 'argon2';
import { ContentService } from '../../src/content/content.service';
import { createPrismaClient, type PrismaClient } from '../../src/prisma/prisma';

export interface SeedOptions {
  prisma?: PrismaClient;
  content?: ContentService;
  adminEmail?: string;
  adminPassword?: string;
}

export async function runSeed(options: SeedOptions = {}): Promise<void> {
  const ownsClient = options.prisma === undefined;
  const prisma = options.prisma ?? createPrismaClient();
  const content = options.content ?? new ContentService();

  try {
    const slugs = [...content.listTrailSlugs()].sort();

    for (const slug of slugs) {
      const { manifest, questions } = content.loadTrail(slug);

      const trail = await prisma.trail.upsert({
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
      let previousModuleId: string | null = null;

      for (const mod of sortedModules) {
        const stableModuleKey = `${manifest.slug}:${mod.key}`;
        const unlockRequiresModuleId = mod.position > 1 ? previousModuleId : null;
        const unlockMinScore = mod.unlockMinScore ?? null;

        const savedModule: { id: string } = await prisma.module.upsert({
          where: { key: stableModuleKey },
          update: {
            trailId: trail.id,
            title: mod.title,
            position: mod.position,
            unlockRequiresModuleId,
            unlockMinScore,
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
          await prisma.lesson.upsert({
            where: { key: stableLessonKey },
            update: {
              moduleId: savedModule.id,
              title: lesson.title,
              type: lesson.type,
              contentUrl: lesson.contentUrl ?? null,
              durationSec: lesson.durationSec,
              position: index + 1,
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

      if (questions) {
        for (const q of questions.questions) {
          if (!q.reviewed) continue;
          const stableQuestionKey = `${manifest.slug}:${q.key}`;
          const moduleId = moduleIdByKey.get(q.moduleKey) ?? null;

          await prisma.question.upsert({
            where: { key: stableQuestionKey },
            update: {
              trailId: trail.id,
              moduleId,
              difficulty: q.difficulty,
              statement: q.statement,
              options: q.options,
              answer: q.answer,
              source: q.source,
              reviewed: q.reviewed,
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
              reviewed: q.reviewed,
            },
          });
        }
      }
    }

    const adminEmail = (options.adminEmail ?? process.env.SEED_ADMIN_EMAIL ?? '')
      .trim()
      .toLowerCase();
    const adminPassword = (options.adminPassword ?? process.env.SEED_ADMIN_PASSWORD ?? '').trim();

    if (!adminEmail || !adminPassword) {
      console.warn(
        'db:seed: SEED_ADMIN_EMAIL ou SEED_ADMIN_PASSWORD ausente; criação do usuário admin ignorada.',
      );
    } else {
      const passwordHash = await argon2.hash(adminPassword);
      await prisma.user.upsert({
        where: { email: adminEmail },
        update: {
          role: 'ADMIN',
          passwordHash,
        },
        create: {
          name: 'Administrador',
          email: adminEmail,
          passwordHash,
          role: 'ADMIN',
        },
      });
    }
  } finally {
    if (ownsClient) {
      await prisma.$disconnect();
    }
  }
}

const isMain = typeof require !== 'undefined' && require.main === module;

if (isMain) {
  runSeed()
    .then(() => {
      console.log('db:seed concluído com sucesso.');
    })
    .catch((err: unknown) => {
      console.error('db:seed falhou:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
