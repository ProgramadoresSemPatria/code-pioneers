import { Global, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import type { ExecutionContext } from '@nestjs/common';
import { throttleTracker } from './client-ip';

export const THROTTLE_TTL_MS = 60_000;
export const THROTTLE_LIMIT = 10;
/** Rotas com limite próprio ganham um contador separado do restante do controller. */
const OWN_BUCKET = new Set(['recover', 'submitComprehension', 'redeem', 'newRelease', 'pdf', 'submitPractical']);

/** Contador por controller (todas as rotas /auth/* dividem o mesmo) + IP; `recover` tem o seu. */
export function throttleKey(ctx: ExecutionContext, tracker: string): string {
  const handler = ctx.getHandler().name;
  const bucket = OWN_BUCKET.has(handler) ? handler : 'all';
  return `${ctx.getClass().name}:${bucket}:${tracker}`;
}

@Global()
@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: THROTTLE_TTL_MS, limit: THROTTLE_LIMIT }],
      getTracker: (req) => throttleTracker(req as Parameters<typeof throttleTracker>[0]),
      generateKey: (ctx, tracker) => throttleKey(ctx, tracker),
    }),
  ],
  exports: [ThrottlerModule],
})
export class ThrottleModule {}
