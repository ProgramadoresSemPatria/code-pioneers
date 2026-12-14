import { z } from 'zod';
import { selectFiles } from '@cp/shared/repo';
import type { GithubClient } from '../../assessments/github.client';

// Mesmos limites da revisão do prático: até 60 arquivos e ~80 KB de conteúdo realmente lido.
export const MAX_FILES = 60;
export const MAX_TOTAL_BYTES = 80_000;

/** Mesma conta no download e na leitura: caminho + conteúdo. */
function fileBytes(f: { path: string; content: string }): number {
  return Buffer.byteLength(f.path) + Buffer.byteLength(f.content);
}

/** Sem caractere de controle, segmento vazio, `.`/`..` nem barra inicial (mesmas regras do `selectFiles`). */
function safePath(path: string): boolean {
  if (/\p{C}/u.test(path)) return false;
  return path.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
}

/**
 * Código do prático lido do `commitSha` (#46). É dado do aluno: só vai para a IA dentro de
 * `<student_submission>`; nunca é executado nem registrado em log.
 */
export const codeSnapshotSchema = z
  .object({
    sha: z.string().min(1).max(64),
    files: z.array(z.object({ path: z.string().min(1).max(1024).refine(safePath), content: z.string() })).max(MAX_FILES),
  })
  .refine((s) => s.files.reduce((n, f) => n + fileBytes(f), 0) <= MAX_TOTAL_BYTES);

export type CodeSnapshot = z.infer<typeof codeSnapshotSchema>;

/** Valida o JSON do banco. Ausente, corrompido, acima dos limites ou de outro commit → `null` (trata como ausente). */
export function readCodeSnapshot(raw: unknown, sha: string): CodeSnapshot | null {
  const parsed = codeSnapshotSchema.safeParse(raw);
  return parsed.success && parsed.data.sha === sha ? parsed.data : null;
}

/** Baixa a seleção de arquivos pelo `sha` (leitura pela API do GitHub, em série). */
export async function downloadCodeSnapshot(
  github: GithubClient,
  repo: { owner: string; repo: string },
  sha: string,
): Promise<CodeSnapshot> {
  const paths = selectFiles(await github.tree(repo, sha)).slice(0, MAX_FILES);
  const files: CodeSnapshot['files'] = [];
  let total = 0;
  for (const path of paths) {
    const content = await github.file(repo, sha, path);
    total += fileBytes({ path, content });
    if (total > MAX_TOTAL_BYTES) break; // a ordem do selectFiles põe o mais importante primeiro
    files.push({ path, content });
  }
  return { sha, files };
}
