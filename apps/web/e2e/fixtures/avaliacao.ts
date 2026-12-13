import type { Page } from '@playwright/test';
import {
  assessmentAcceptedSchema,
  assessmentViewSchema,
  examStartResponseSchema,
  examSubmitResultSchema,
  examSubmitSchema,
  interviewTurnSchema,
  practicalSubmitSchema,
  type AssessmentView,
  type ExamStartResponse,
} from '@cp/shared/dto/assessment';
import {
  challengeDtoSchema,
  enrollmentOverviewSchema,
  type EnrollmentOverview,
} from '@cp/shared/dto/enrollment';
import { overview } from './aprendizagem';

export { comSessao, expectSemViolacoes } from './aprendizagem';

type Summary = EnrollmentOverview['assessments']['exam'];

/** Painel com as aulas concluídas e as avaliações pedidas; valida com o schema da API. */
export function overviewAv(o: {
  exam?: Summary;
  practical?: Summary;
  interview?: Summary;
  canStartExam?: boolean;
}): EnrollmentOverview {
  const base = overview({ nivel1Unlocked: true, canStartExam: o.canStartExam ?? true });
  return enrollmentOverviewSchema.parse({
    ...base,
    enrollment: { ...base.enrollment, status: 'ASSESSING' },
    assessments: { exam: o.exam ?? null, practical: o.practical ?? null, interview: o.interview ?? null },
  });
}

export async function mockOverviewAv(page: Page, o: EnrollmentOverview) {
  await page.route('**/api/enrollments/me', (route) => route.fulfill({ status: 200, json: o }));
}

export const ERRO = (code: string, message = 'x') => ({ error: { code, message } });

// ---------- Prova ----------

export const EXAM_ID = 'exam1';

export const PROVA: ExamStartResponse = examStartResponseSchema.parse({
  assessmentId: EXAM_ID,
  questions: Array.from({ length: 10 }, (_, i) => ({
    questionId: `q${i + 1}`,
    statement: `Enunciado da questão ${i + 1}?`,
    options: [`Alternativa A${i + 1}`, `Alternativa B${i + 1}`, `Alternativa C${i + 1}`, `Alternativa D${i + 1}`],
  })),
});

/** `POST exam/start` (200) e `POST :id/submit`; devolve os corpos recebidos no submit. */
export async function mockProva(page: Page, o: { submitDelayMs?: number } = {}) {
  const submits: unknown[] = [];
  await page.route('**/api/assessments/exam/start', (route) => route.fulfill({ status: 200, json: PROVA }));
  await page.route(`**/api/assessments/${EXAM_ID}/submit`, async (route) => {
    submits.push(examSubmitSchema.parse(route.request().postDataJSON()));
    if (o.submitDelayMs) await new Promise((r) => setTimeout(r, o.submitDelayMs));
    await route.fulfill({
      status: 200,
      json: examSubmitResultSchema.parse({ score: 14, correct: 7, total: 10 }),
    });
  });
  return { submits };
}

export function provaConcluida(): AssessmentView {
  return assessmentViewSchema.parse({ id: EXAM_ID, type: 'EXAM', status: 'COMPLETED', score: 14, maxScore: 20 });
}

// ---------- Prático ----------

export const PRACTICAL_ID = 'prat1';
export const REPO = 'https://github.com/ada/calculadora';

export const DESAFIO = challengeDtoSchema.parse({
  desafio: '# Desafio: API de tarefas\n\nConstrua uma API REST de tarefas com testes.\n',
  rubrica: '# Rubrica\n\nArquitetura, segurança, qualidade, testes e README.\n',
  amostras: [{ name: 'contrato.json', url: '/trails/full-stack-engineer/challenge/amostras/contrato.json' }],
});

export async function mockDesafio(page: Page) {
  await page.route('**/api/trails/full-stack-engineer/challenge', (route) =>
    route.fulfill({ status: 200, json: DESAFIO }),
  );
}

export function revisaoPratico(status: AssessmentView['status'] = 'COMPLETED'): AssessmentView {
  return assessmentViewSchema.parse({
    id: PRACTICAL_ID,
    type: 'PRACTICAL',
    status,
    score: status === 'COMPLETED' ? 24 : null,
    maxScore: 30,
    ...(status === 'COMPLETED'
      ? {
          review: {
            rubric: { architecture: 4, security: 3, codeQuality: 5, tests: 4, readme: 5 },
            comments: ['A separação em camadas está clara.', 'Faltou validar a entrada das rotas.'],
            skills: ['TypeScript', 'REST', 'Testes automatizados'],
          },
        }
      : {}),
  });
}

/** Servidor do prático: POST aceita (ou recusa), GET responde AWAITING_AI e depois a sequência dada. */
export async function mockPratico(
  page: Page,
  o: { post?: { status: number; code?: string }; views?: AssessmentView[] } = {},
) {
  const calls = { post: 0, get: 0, retry: 0, bodies: [] as unknown[] };
  const views = o.views ?? [revisaoPratico('AWAITING_AI'), revisaoPratico('COMPLETED')];
  await page.route('**/api/assessments/practical', (route) => {
    calls.post += 1;
    const body = route.request().postDataJSON() as unknown;
    calls.bodies.push(body);
    if (o.post && o.post.status !== 202) {
      return route.fulfill({ status: o.post.status, json: ERRO(o.post.code ?? 'ERRO') });
    }
    practicalSubmitSchema.parse(body);
    return route.fulfill({ status: 202, json: assessmentAcceptedSchema.parse({ assessmentId: PRACTICAL_ID }) });
  });
  await page.route(`**/api/assessments/${PRACTICAL_ID}`, (route) => {
    const v = views[Math.min(calls.get, views.length - 1)]!;
    calls.get += 1;
    return route.fulfill({ status: 200, json: v });
  });
  await page.route(`**/api/assessments/${PRACTICAL_ID}/retry`, (route) => {
    calls.retry += 1;
    return route.fulfill({ status: 202, json: { assessmentId: PRACTICAL_ID } });
  });
  return calls;
}

// ---------- Entrevista ----------

export const INTERVIEW_ID = 'ent1';

type Turn = NonNullable<AssessmentView['turns']>[number];

/**
 * Entrevista com estado: depois de `start` ou de cada `turn`, o 1º GET devolve AWAITING_AI
 * (campo travado) e o seguinte entrega a próxima pergunta da IA (ou COMPLETED após a 5ª resposta).
 */
export async function mockEntrevista(
  page: Page,
  o: {
    emptyTurnBody?: boolean;
    startStatus?: number;
    startCode?: string;
    /** O `start` falha como a API: a entrevista é criada já em FAILED_AI e o POST devolve `startStatus`. */
    startCreatesFailed?: boolean;
    /** O turno é salvo, mas o enfileiramento falha: FAILED_AI e o POST devolve este erro. */
    turnFailure?: { status: number; code: string };
    initialTurns?: Turn[];
    initialStatus?: AssessmentView['status'];
  } = {},
) {
  const state = {
    turns: [...(o.initialTurns ?? [])],
    status: o.initialStatus ?? 'IN_PROGRESS',
    waits: o.initialStatus === 'AWAITING_AI' ? 1 : 0,
    started: 0,
    retries: 0,
    posted: [] as string[],
  };
  const aiCount = () => state.turns.filter((t) => t.speaker === 'AI').length;
  const nextNo = () => state.turns.length + 1;

  const view = (): AssessmentView =>
    assessmentViewSchema.parse({
      id: INTERVIEW_ID,
      type: 'INTERVIEW',
      status: state.status,
      score: state.status === 'COMPLETED' ? 28 : null,
      maxScore: 35,
      turns: state.turns,
    });

  await page.route('**/api/assessments/interview/start', (route) => {
    state.started += 1;
    if (o.startStatus && o.startStatus !== 202) {
      if (o.startCreatesFailed) state.status = 'FAILED_AI';
      return route.fulfill({ status: o.startStatus, json: ERRO(o.startCode ?? 'ERRO') });
    }
    if (state.turns.length === 0) {
      state.status = 'AWAITING_AI';
      state.waits = 1;
    }
    return route.fulfill({ status: 202, json: { assessmentId: INTERVIEW_ID } });
  });
  await page.route(`**/api/assessments/interview/${INTERVIEW_ID}/turn`, (route) => {
    const body = interviewTurnSchema.parse(route.request().postDataJSON());
    state.posted.push(body.text);
    state.turns.push({ turnNo: nextNo(), speaker: 'CANDIDATE', text: body.text });
    if (o.turnFailure) {
      state.status = 'FAILED_AI';
      return route.fulfill({ status: o.turnFailure.status, json: ERRO(o.turnFailure.code) });
    }
    state.status = 'AWAITING_AI';
    state.waits = 1;
    if (o.emptyTurnBody) return route.fulfill({ status: 202, body: '' });
    return route.fulfill({ status: 202, json: { assessmentId: INTERVIEW_ID } });
  });
  await page.route(`**/api/assessments/${INTERVIEW_ID}/retry`, (route) => {
    state.retries += 1;
    state.status = 'AWAITING_AI';
    state.waits = 1;
    return route.fulfill({ status: 202, json: { assessmentId: INTERVIEW_ID } });
  });
  await page.route(`**/api/assessments/${INTERVIEW_ID}`, (route) => {
    if (state.status === 'AWAITING_AI') {
      if (state.waits > 0) {
        state.waits -= 1;
      } else if (aiCount() >= 5) {
        state.status = 'COMPLETED';
      } else {
        state.turns.push({
          turnNo: nextNo(),
          speaker: 'AI',
          text: `Pergunta ${aiCount() + 1}: por que você decidiu assim no arquivo ${aiCount() + 1}?`,
        });
        state.status = 'IN_PROGRESS';
      }
    }
    return route.fulfill({ status: 200, json: view() });
  });
  return state;
}
