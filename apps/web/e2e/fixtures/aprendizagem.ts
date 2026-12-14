import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import type { EnrollmentOverview, LessonView, TrailSummary } from '@cp/shared/dto/enrollment';

export const USUARIO = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };

export const TRILHAS: TrailSummary[] = [
  {
    slug: 'full-stack-engineer',
    name: 'Full Stack Engineer',
    description: 'Do HTML ao deploy: interfaces, APIs e banco de dados.',
  },
  {
    slug: 'ai-engineer',
    name: 'AI Engineer',
    description: 'Modelos, prompts e produtos com IA em produção.',
  },
  {
    slug: 'data-engineer',
    name: 'Data Engineer',
    description: 'Pipelines, modelagem e qualidade de dados.',
  },
];

/** Cookie `cp_session` + `GET /api/auth/me`. */
export async function comSessao(page: Page) {
  await page.context().addCookies([{ name: 'cp_session', value: 'teste', url: urlBase() }]);
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 200, json: USUARIO }));
}

function urlBase(): string {
  return `http://localhost:${process.env.E2E_PORT ?? 3123}`;
}

export async function mockTrilhas(page: Page) {
  await page.route('**/api/trails', (route) => route.fulfill({ status: 200, json: TRILHAS }));
}

/** axe sem violações `serious`/`critical`. */
export async function expectSemViolacoes(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const graves = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(graves).toEqual([]);
}

function aula(id: string, title: string, extra: Partial<EnrollmentOverview['modules'][number]['lessons'][number]> = {}) {
  return { id, title, type: 'TEXT' as const, durationSec: 300, completed: false, comprehension: null, ...extra };
}

/** Fundamentos liberado (3 aulas, a 1ª concluída com Nível 4); Nível 1 travado por padrão. */
export function overview(opts: { nivel1Unlocked?: boolean; canStartExam?: boolean } = {}): EnrollmentOverview {
  return {
    enrollment: {
      id: 'e1',
      status: 'IN_PROGRESS',
      trail: { slug: 'full-stack-engineer', name: 'Full Stack Engineer' },
    },
    modules: [
      {
        id: 'm2',
        title: 'Nível 1: Interfaces',
        position: 2,
        unlocked: opts.nivel1Unlocked ?? false,
        lessons: [aula('l4', 'Flexbox na prática'), aula('l5', 'Grid na prática'), aula('l6', 'Formulários acessíveis')],
      },
      {
        id: 'm1',
        title: 'Fundamentos',
        position: 1,
        unlocked: true,
        lessons: [
          aula('l1', 'Como a web funciona', {
            completed: true,
            comprehension: { status: 'DONE', aiLevel: 4, aiFeedback: 'Boa explicação.' },
          }),
          aula('l2', 'HTML semântico'),
          aula('l3', 'CSS essencial'),
        ],
      },
    ],
    assessments: { exam: null, practical: null, interview: null },
    canStartExam: opts.canStartExam ?? false,
  };
}

export async function mockOverview(page: Page, o: EnrollmentOverview = overview()) {
  await page.route('**/api/enrollments/me', (route) => route.fulfill({ status: 200, json: o }));
}

export function lessonText(o: Partial<LessonView> = {}): LessonView {
  return {
    id: 'l1',
    title: 'Como a web funciona',
    type: 'TEXT',
    durationSec: 300,
    contentUrl: null,
    markdown: '## Cliente e servidor\n\nO navegador pede, o servidor responde.\n',
    explainPrompt: 'Explique o caminho de uma requisição.',
    module: { id: 'm1', title: 'Fundamentos' },
    progress: { watchedSeconds: 0, completed: false },
    comprehension: null,
    video: null,
    ...o,
  };
}

export function lessonVideo(o: Partial<LessonView> = {}): LessonView {
  return lessonText({
    id: 'l2',
    title: 'HTML semântico',
    type: 'VIDEO',
    durationSec: 600,
    contentUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    markdown: 'Resumo da aula em vídeo.',
    ...o,
  });
}

/** Casa `/api/lessons/:id` com ou sem query (`?include=video`), nunca `/progress` nem `/comprehension`. */
export function rotaAula(id: string): (url: URL) => boolean {
  return (url) => url.pathname === `/api/lessons/${id}`;
}

/** Responde `GET /api/lessons/:id` e impede qualquer requisição ao YouTube. */
export async function mockLesson(page: Page, lesson: LessonView) {
  await bloquearYoutube(page);
  await page.route(rotaAula(lesson.id), (route) => route.fulfill({ status: 200, json: lesson }));
}

// Regex: o glob "**/youtube-nocookie.com/**" não casa www.youtube-nocookie.com.
// A página do "player" só registra as mensagens recebidas em window.__got e é a origem
// youtube-nocookie real do iframe, de onde os testes postam mensagens para o pai.
const PLAYER_HTML = `<!doctype html><title>player</title><script>
window.__got = [];
window.addEventListener('message', (e) => window.__got.push(e.data));
</script>`;

export async function bloquearYoutube(page: Page) {
  await page.route(/^https:\/\/([^/]*\.)?youtube(-nocookie)?\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: PLAYER_HTML }),
  );
}

/** Frame do player (origem youtube-nocookie). */
export function playerFrame(page: Page) {
  const frame = page.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'));
  if (!frame) throw new Error('iframe do player não carregou');
  return frame;
}

/** Posta, de dentro do iframe, mensagens `infoDelivery` com currentTime e playerState. */
export async function playerEnviar(page: Page, tempos: number[], playerState = 1) {
  await playerFrame(page).evaluate(
    ({ tempos, playerState }) => {
      for (const t of tempos) {
        parent.postMessage(
          JSON.stringify({ event: 'infoDelivery', info: { currentTime: t, playerState } }),
          '*',
        );
      }
    },
    { tempos, playerState },
  );
}
