// O prefixo `e2e-only-` é recusado em produção pela API (resolveProxySecret) e pelo web (next.config.ts):
// nunca use este valor, nem outro com esse prefixo, fora dos testes.
// Segredo SÓ de teste (não é credencial): o webServer do Playwright o passa ao Next e à fake-api,
// que o exige em x-proxy-auth como a API real (ADR 0020). Tem 32+ caracteres, como em produção.
export const E2E_PROXY_SECRET = 'e2e-only-proxy-secret-not-a-credential-0123456789';
