import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { AppModule } from '../src/app.module';

// Os controllers são stubs até as tarefas T8–T18: toda rota responde 501.
describe('stubs de rota (T1B)', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    http = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /auth/me → 501', async () => {
    await request(http).get('/auth/me').expect(501);
  });

  it.each([
    ['post', '/auth/register'],
    ['post', '/auth/login'],
    ['post', '/auth/logout'],
    ['get', '/trails'],
    ['get', '/trails/ai-engineer/challenge'],
    ['post', '/enrollments'],
    ['get', '/enrollments/me'],
    ['post', '/enrollments/e1/finalize'],
    ['post', '/enrollments/e1/release'],
    ['post', '/lessons/l1/progress'],
    ['post', '/lessons/l1/comprehension'],
    ['get', '/comprehension/c1'],
    ['post', '/assessments/exam/start'],
    ['post', '/assessments/a1/submit'],
    ['get', '/assessments/a1'],
    ['post', '/assessments/practical'],
    ['post', '/assessments/a1/retry'],
    ['post', '/assessments/interview/start'],
    ['post', '/assessments/interview/a1/turn'],
    ['post', '/integrity-events'],
    ['post', '/certificates/release'],
    ['get', '/certificates/TLFS26-AAAA-AAAA-AAAA/pdf'],
    ['get', '/verify/TLFS26-AAAA-AAAA-AAAA'],
    ['get', '/.well-known/cert-keys.json'],
    ['post', '/admin/certificates/TLFS26-AAAA-AAAA-AAAA/revoke'],
  ] as const)('%s %s → 501', async (method, path) => {
    await request(http)[method](path).expect(501);
  });
});
