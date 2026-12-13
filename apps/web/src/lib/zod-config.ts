import { z } from 'zod';

// O zod 4 testa `Function("")` para ligar o JIT dos schemas; sob CSP sem 'unsafe-eval'
// isso vira uma violação (inofensiva, mas ruidosa). Sem JIT o resultado é o mesmo (ADR 0018).
z.config({ jitless: true });
