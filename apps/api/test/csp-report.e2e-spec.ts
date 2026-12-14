import type { Server } from 'node:http';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';

type ErrorBody = { error: { code: string } };

const legacy = JSON.stringify({
  'csp-report': {
    'document-uri': 'https://web.exemplo.com/aulas/1?token=segredo',
    'effective-directive': 'script-src-elem',
    'blocked-uri': 'https://evil.exemplo.com/x.js',
    disposition: 'enforce',
  },
});

const reportingApi = JSON.stringify([
  {
    type: 'csp-violation',
    body: { documentURL: 'https://web.exemplo.com/', effectiveDirective: 'img-src', blockedURL: 'data' },
  },
]);

describe('POST /csp-report (ADR 0030)', () => {
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('application/csp-report → 204 e loga só o resumo (sem query)', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    await request(server)
      .post('/csp-report')
      .set('content-type', 'application/csp-report')
      .send(legacy)
      .expect(204);
    const lines = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('csp-violation'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"directive":"script-src-elem"');
    expect(lines[0]).toContain('"blocked":"https://evil.exemplo.com"');
    expect(lines[0]).not.toContain('segredo');
    warn.mockRestore();
  });

  it('application/reports+json → 204', async () => {
    await request(server)
      .post('/csp-report')
      .set('content-type', 'application/reports+json')
      .send(reportingApi)
      .expect(204);
  });

  it('outro tipo → 415 (text/plain cai no jsonOnly; application/json no controller)', async () => {
    const plain = await request(server)
      .post('/csp-report')
      .set('content-type', 'text/plain')
      .send('x')
      .expect(415);
    expect((plain.body as ErrorBody).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const json = await request(server).post('/csp-report').send({ a: 1 }).expect(415);
    expect((json.body as ErrorBody).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('JSON inválido → 400; corpo acima de 10 KB → 413', async () => {
    await request(server)
      .post('/csp-report')
      .set('content-type', 'application/csp-report')
      .send('{nao-json')
      .expect(400);
    await request(server)
      .post('/csp-report')
      .set('content-type', 'application/csp-report')
      .send(JSON.stringify({ 'csp-report': { pad: 'x'.repeat(11 * 1024) } }))
      .expect(413);
  });

  it('o tipo de relatório só é aceito nesta rota (jsonOnly continua valendo no resto)', async () => {
    await request(server)
      .post('/auth/login')
      .set('content-type', 'application/csp-report')
      .send(legacy)
      .expect(415);
  });

  it('rate limit: acima de 30/min por IP → 429', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      const res = await request(server)
        .post('/csp-report')
        .set('content-type', 'application/reports+json')
        .send('[]');
      last = res.status;
    }
    expect(last).toBe(429);
  });
});
