import { describe, expect, it } from 'vitest';
import { createQuestionTimer } from './question-timer';

function clock() {
  let t = 1000;
  return { now: () => t, tick: (ms: number) => void (t += ms) };
}

describe('createQuestionTimer', () => {
  it('mede o tempo de cada questão', () => {
    const c = clock();
    const timer = createQuestionTimer(c.now);
    timer.enter('q1');
    c.tick(4000);
    timer.enter('q2');
    c.tick(1500);
    timer.leave();
    expect(timer.total('q1')).toBe(4000);
    expect(timer.total('q2')).toBe(1500);
  });

  it('acumula quando o aluno volta à questão', () => {
    const c = clock();
    const timer = createQuestionTimer(c.now);
    timer.enter('q1');
    c.tick(3000);
    timer.enter('q2');
    c.tick(2000);
    timer.enter('q1');
    c.tick(1000);
    timer.leave();
    expect(timer.total('q1')).toBe(4000);
    expect(timer.total('q2')).toBe(2000);
  });

  it('inclui o trecho em andamento e não conta duas vezes ao reentrar na mesma questão', () => {
    const c = clock();
    const timer = createQuestionTimer(c.now);
    timer.enter('q1');
    c.tick(500);
    timer.enter('q1');
    c.tick(500);
    expect(timer.total('q1')).toBe(1000);
  });

  it('questão nunca vista dá 0 e o total é limitado a 24 h', () => {
    const c = clock();
    const timer = createQuestionTimer(c.now);
    expect(timer.total('x')).toBe(0);
    timer.enter('x');
    c.tick(90_000_000);
    timer.leave();
    expect(timer.total('x')).toBe(86_400_000);
  });
});
