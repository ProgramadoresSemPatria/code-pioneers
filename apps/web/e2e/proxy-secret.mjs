// Segredo SÓ de teste (não é credencial): o webServer do Playwright o passa ao Next e à fake-api,
// que o exige em x-proxy-auth como a API real (ADR 0020). Tem 32+ caracteres, como em produção.
export const E2E_PROXY_SECRET = 'e2e-only-proxy-secret-not-a-credential-0123456789';
