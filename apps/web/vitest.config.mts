import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // O tsconfig usa jsx "preserve" (Next compila); nos testes, o runtime automático do React.
  oxc: { jsx: { runtime: 'automatic' } },
  test: { name: 'web', environment: 'node', include: ['src/**/*.test.ts', '*.test.ts'] },
});
