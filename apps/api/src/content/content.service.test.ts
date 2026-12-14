import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CHALLENGE_SECTIONS, LESSON_SECTIONS, VIDEO_GUIDE_SECTIONS } from '@cp/shared/content';
import type { TrailSlug } from '@cp/shared/public-code';
import { ContentService } from './content.service';

const SLUGS: TrailSlug[] = ['full-stack-engineer', 'ai-engineer', 'data-engineer'];

describe('ContentService (conteúdo real do repositório)', () => {
  const service = new ContentService();

  it('listTrailSlugs lista as 3 trilhas', () => {
    expect(service.listTrailSlugs().sort()).toEqual([...SLUGS].sort());
  });

  // Estes testes leem content/ de verdade e não podem supor trilhas vazias: cada dono preenche
  // a sua. O caso "trilha incompleta" fica nos testes de raiz temporária, mais abaixo.
  it('loadTrail lê as 3 trilhas (2 módulos × 3 aulas; só aulas do manifesto)', () => {
    for (const slug of SLUGS) {
      const t = service.loadTrail(slug);
      expect(t.manifest.slug).toBe(slug);
      expect(t.manifest.modules).toHaveLength(2);
      expect(t.manifest.modules.flatMap((m) => m.lessons)).toHaveLength(6);
      expect(t.manifest.modules[1]!.unlockMinScore).toBe(3);
      const lessonKeys = t.manifest.modules.flatMap((m) => m.lessons.map((l) => l.key));
      for (const key of Object.keys(t.lessons)) expect(lessonKeys).toContain(key);
      expect(t.questions === null || Array.isArray(t.questions.questions)).toBe(true);
    }
  });

  it('loadChallenge lê o desafio com as 5 seções', () => {
    for (const slug of SLUGS) {
      const c = service.loadChallenge(slug);
      for (const s of CHALLENGE_SECTIONS) expect(c.desafio).toContain(`## ${s}`);
      expect(c.rubrica === null || typeof c.rubrica === 'string').toBe(true);
      expect(Array.isArray(c.amostras)).toBe(true);
    }
  });

  it('checkContent({ requireComplete: false }) não acusa aula ainda não escrita', () => {
    const r = service.checkContent({ requireComplete: false });
    expect(r.map((x) => x.slug).sort()).toEqual([...SLUGS].sort());
    for (const x of r) expect(x.problems).toEqual([]);
  });

  // P37: vídeo com `reviewed: false` também é pendência (aguarda a revisão cruzada humana, ADR 0030).
  it('checkContent({ requireComplete: true }) só acusa pendências de aulas, questões, rubrica e revisão de vídeo', () => {
    const r = service.checkContent({ requireComplete: true });
    expect(r.map((x) => x.slug).sort()).toEqual([...SLUGS].sort());
    for (const x of r) {
      for (const p of x.problems) {
        expect(p).toMatch(
          /aulas\/|questoes\.json|rubrica\.md|^trail\.json: [a-z0-9-]+ tem vídeo sem revisão humana \(reviewed: false\)$/,
        );
      }
    }
  });

  it('checkContent filtra por trilha', () => {
    const r = service.checkContent({ requireComplete: true, trail: 'ai-engineer' });
    expect(r.map((x) => x.slug)).toEqual(['ai-engineer']);
  });

  it('recusa slug que tenta sair da raiz content/', () => {
    expect(() => service.loadTrail('../..' as TrailSlug)).toThrow();
    expect(() => service.loadChallenge('../../etc' as TrailSlug)).toThrow();
  });
});

describe('ContentService (raiz temporária)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const lessons = (p: string) => [1, 2, 3].map((i) => ({
    key: `${p}-${i}`,
    title: `Aula ${p}${i}`,
    type: 'TEXT',
    durationSec: 600,
    file: `aulas/${p}-${i}.md`,
  }));
  const manifest = (file?: string) => {
    const m = {
      slug: 'data-engineer',
      name: 'Data',
      description: 'd',
      modules: [
        { key: 'fundamentos', title: 'F', position: 1, lessons: lessons('fund') },
        { key: 'nivel-1', title: 'N', position: 2, unlockMinScore: 3, lessons: lessons('n1') },
      ],
    };
    if (file) m.modules[0]!.lessons[0]!.file = file;
    return m;
  };

  function setup(opts: { files?: Record<string, string>; manifestFile?: string; desafio?: string }) {
    const root = mkdtempSync(join(tmpdir(), 'cp-content-'));
    dirs.push(root);
    const dir = join(root, 'data-engineer');
    mkdirSync(join(dir, 'aulas'), { recursive: true });
    writeFileSync(join(dir, 'trail.json'), JSON.stringify(manifest(opts.manifestFile)));
    writeFileSync(
      join(dir, 'desafio.md'),
      opts.desafio ?? CHALLENGE_SECTIONS.map((s) => `## ${s}\nx`).join('\n'),
    );
    for (const [name, body] of Object.entries(opts.files ?? {})) writeFileSync(join(dir, name), body);
    return new ContentService(root);
  }

  it('listSamples ignora dotfiles e samplePath só aceita nome da lista, sem ler desafio/rubrica', () => {
    const s = setup({});
    const dir = join(dirs.at(-1)!, 'data-engineer');
    mkdirSync(join(dir, 'amostras'));
    writeFileSync(join(dir, 'amostras', 'exemplo.csv'), 'a,b\n1,2\n');
    writeFileSync(join(dir, 'amostras', '.segredo'), 'x');
    writeFileSync(join(dir, 'amostras', '日本.csv'), 'x');
    expect(s.listSamples('data-engineer')).toEqual(['exemplo.csv', '日本.csv']);
    expect(s.loadChallenge('data-engineer').amostras).toEqual(['exemplo.csv', '日本.csv']);
    expect(s.samplePath('data-engineer', 'exemplo.csv')).toMatch(/amostras[/\\]exemplo\.csv$/);
    expect(() => s.samplePath('data-engineer', '.segredo')).toThrow();
    expect(() => s.samplePath('data-engineer', '../trail.json')).toThrow();
    expect(() => s.samplePath('data-engineer', 'outro.csv')).toThrow();
    expect(() => s.samplePath('../..' as TrailSlug, 'exemplo.csv')).toThrow();
    // desafio.md ausente não impede o download de amostras
    rmSync(join(dir, 'desafio.md'));
    expect(s.samplePath('data-engineer', 'exemplo.csv')).toContain('exemplo.csv');
  });

  it('lê a aula escrita e acusa seções faltando mesmo sem requireComplete', () => {
    const s = setup({ files: { 'aulas/fund-1.md': '## Objetivo\nso isso' } });
    expect(s.loadTrail('data-engineer').lessons['fund-1']).toContain('Objetivo');
    const [r] = s.checkContent({ requireComplete: false });
    expect(r!.problems).toHaveLength(1);
    expect(r!.problems[0]).toContain('Explicação');
  });

  it('reprova cabeçalho Setext nas aulas, com arquivo, linha e orientação', () => {
    const body = LESSON_SECTIONS.map((t) => `## ${t}\nx`).join('\n') + '\n\nResumo para a IA\n=====\nvaza\n';
    const s = setup({ files: { 'aulas/fund-1.md': body } });
    const [r] = s.checkContent({ requireComplete: false });
    expect(r!.problems).toHaveLength(1);
    expect(r!.problems[0]).toMatch(/^aulas\/fund-1\.md:\d+: cabeçalho estilo Setext/);
    expect(r!.problems[0]).toContain('use "## Resumo para a IA"');
  });

  it('aula com " ## Resumo para a IA" recuado conta como seção', () => {
    const body = LESSON_SECTIONS.filter((t) => t !== 'Resumo para a IA').map((t) => `## ${t}\nx`).join('\n') + '\n  ## Resumo para a IA\nr\n';
    const s = setup({ files: { 'aulas/fund-1.md': body } });
    expect(s.checkContent({ requireComplete: false })[0]!.problems).toEqual([]);
  });

  it('requireComplete acusa as 6 aulas, as questões e a rubrica que faltam', () => {
    const [r] = setup({}).checkContent({ requireComplete: true });
    expect(r!.problems.filter((p) => p.includes('aulas/'))).toHaveLength(6);
    expect(r!.problems.some((p) => p.includes('questoes.json'))).toBe(true);
    expect(r!.problems.some((p) => p.includes('rubrica.md'))).toBe(true);
  });

  it('aula completa não gera problema', () => {
    const full = LESSON_SECTIONS.map((x) => `## ${x}\nx`).join('\n');
    const s = setup({ files: { 'aulas/fund-1.md': full } });
    expect(s.checkContent({ requireComplete: false })[0]!.problems).toEqual([]);
  });

  it('desafio sem seções gera problema; trail.json inválido também', () => {
    const s = setup({ desafio: '## Contexto\nx' });
    const [r] = s.checkContent({ requireComplete: false });
    expect(r!.problems.some((p) => p.includes('desafio.md'))).toBe(true);
    const bad = setup({});
    writeFileSync(join(dirs.at(-1)!, 'data-engineer', 'trail.json'), '{"slug":"data-engineer"}');
    expect(bad.checkContent({ requireComplete: false })[0]!.problems[0]).toContain('trail.json');
  });

  it('recusa symlink de aula para fora da raiz e o checkContent acusa', () => {
    const outside = mkdtempSync(join(tmpdir(), 'cp-outside-'));
    dirs.push(outside);
    writeFileSync(join(outside, 'segredo.md'), '## Objetivo\nsegredo');
    const s = setup({});
    symlinkSync(join(outside, 'segredo.md'), join(dirs.at(-1)!, 'data-engineer', 'aulas', 'fund-1.md'));
    expect(() => s.loadTrail('data-engineer')).toThrow(/fora da raiz/);
    const [r] = s.checkContent({ requireComplete: false });
    expect(r!.problems.some((p) => p.includes('symlink') || p.includes('fora da raiz'))).toBe(true);
  });

  describe('vídeo de apoio e guia (P37)', () => {
    const video = (over: object = {}) => ({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Vídeo',
      channel: 'Canal',
      durationSec: 600,
      guide: 'videos/fund-1.md',
      reviewed: true,
      ...over,
    });
    const guideBody = (skip?: string) =>
      VIDEO_GUIDE_SECTIONS.filter((t) => t !== skip).map((t) => `## ${t}\nx`).join('\n');
    const withVideo = (o: { video?: object; guide?: string } = {}) => {
      const s = setup({});
      const dir = join(dirs.at(-1)!, 'data-engineer');
      mkdirSync(join(dir, 'videos'), { recursive: true });
      if (o.guide !== undefined) writeFileSync(join(dir, 'videos', 'fund-1.md'), o.guide);
      const m = manifest();
      (m.modules[0]!.lessons[0] as Record<string, unknown>).video = video(o.video);
      writeFileSync(join(dir, 'trail.json'), JSON.stringify(m));
      return { s, dir };
    };

    it('guia ausente é problema; com guia, loadTrail devolve videoGuides só dele', () => {
      const { s } = withVideo();
      expect(s.checkContent({ requireComplete: false })[0]!.problems).toContain(
        'videos/fund-1.md: guia do vídeo ausente',
      );
      expect(s.loadTrail('data-engineer').videoGuides).toEqual({});
      const ok = withVideo({ guide: guideBody() });
      expect(ok.s.checkContent({ requireComplete: false })[0]!.problems).toEqual([]);
      expect(ok.s.loadTrail('data-engineer').videoGuides['fund-1']).toContain('## Sobre o vídeo');
    });

    it('guia sem seção é problema', () => {
      const { s } = withVideo({ guide: guideBody('Pontos de atenção') });
      expect(s.checkContent({ requireComplete: false })[0]!.problems).toContain(
        'videos/fund-1.md: faltam as seções Pontos de atenção',
      );
    });

    it('guia com cabeçalho Setext é problema, com o caminho do guia', () => {
      const { s } = withVideo({ guide: `${guideBody()}\n\nPontos extras\n=====\n` });
      const p = s.checkContent({ requireComplete: false })[0]!.problems;
      expect(p).toHaveLength(1);
      expect(p[0]).toMatch(/^videos\/fund-1\.md:\d+: cabeçalho estilo Setext/);
    });

    it('reviewed: false só reprova com requireComplete', () => {
      const { s } = withVideo({ guide: guideBody(), video: { reviewed: false } });
      const msg = 'trail.json: fund-1 tem vídeo sem revisão humana (reviewed: false)';
      expect(s.checkContent({ requireComplete: false })[0]!.problems).not.toContain(msg);
      expect(s.checkContent({ requireComplete: true })[0]!.problems).toContain(msg);
    });

    it('guia que é symlink para fora da trilha: loadTrail ignora o guia e checkContent acusa', () => {
      const outside = mkdtempSync(join(tmpdir(), 'cp-outside-'));
      dirs.push(outside);
      writeFileSync(join(outside, 'segredo.md'), guideBody());
      const { s, dir } = withVideo();
      symlinkSync(join(outside, 'segredo.md'), join(dir, 'videos', 'fund-1.md'));
      mkdirSync(join(dir, 'aulas'), { recursive: true });
      writeFileSync(join(dir, 'aulas', 'fund-1.md'), '## Objetivo\nx');
      // MUDANÇA INTENCIONAL (auditoria P37): antes `loadTrail` lançava /fora da raiz/ e derrubava
      // todas as aulas da trilha por causa de um arquivo opcional. Agora o guia só fica de fora.
      const t = s.loadTrail('data-engineer');
      expect(Object.keys(t.lessons)).toContain('fund-1');
      expect('fund-1' in t.videoGuides).toBe(false);
      expect(
        s.checkContent({ requireComplete: false })[0]!.problems.some((p) => p.includes('fora da raiz')),
      ).toBe(true);
    });

    it('guia maior que 64 KiB fica fora de videoGuides e o check acusa', () => {
      const { s } = withVideo({ guide: `${guideBody()}\n${'x'.repeat(64 * 1024 + 1)}` });
      expect('fund-1' in s.loadTrail('data-engineer').videoGuides).toBe(false);
      expect(s.checkContent({ requireComplete: false })[0]!.problems).toContain(
        'videos/fund-1.md: guia do vídeo maior que 64 KiB',
      );
    });
  });

  it('recusa pasta da trilha que é symlink para fora da raiz', () => {
    const outside = mkdtempSync(join(tmpdir(), 'cp-outside-'));
    dirs.push(outside);
    const root = mkdtempSync(join(tmpdir(), 'cp-content-'));
    dirs.push(root);
    symlinkSync(outside, join(root, 'data-engineer'));
    const s = new ContentService(root);
    expect(() => s.loadChallenge('data-engineer')).toThrow(/fora da raiz/);
  });

  it('loadTrail recusa manifest.slug diferente da pasta', () => {
    const s = setup({});
    const p = join(dirs[0]!, 'data-engineer', 'trail.json');
    writeFileSync(p, JSON.stringify({ ...manifest(), slug: 'ai-engineer' }));
    expect(() => s.loadTrail('data-engineer')).toThrow(/slug/);
  });

  it('recusa caminho de aula fora de content/ mesmo que o manifesto escape', () => {
    const s = setup({ manifestFile: '../../fora.md' });
    expect(() => s.loadTrail('data-engineer')).toThrow();
  });
});
