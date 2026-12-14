import { loadDevEnv } from '../src/common/load-dev-env.js';

loadDevEnv();

// Os testes e2e usam o banco de teste: o PrismaModule lê DATABASE_URL.
if (process.env.DATABASE_URL_TEST) process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;

// Valores fixos de teste (não são segredos): sessão, cookie e proxy confiável (1 salto) para o throttle por X-Forwarded-For.
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres-0123456789';
process.env.COOKIE_SECURE = 'false';
process.env.TRUST_PROXY = '1';
