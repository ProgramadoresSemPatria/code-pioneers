import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { normalizeIp } from '@nestjs/throttler';

export const CLIENT_IP_HEADER = 'x-client-ip';

interface RequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * IP do cliente para throttle, atraso de login e hash de IP (ADR 0020).
 * Com `PROXY_SHARED_SECRET` configurado, o middleware já garantiu que só o proxy do web chega aqui, e o web
 * envia `x-client-ip` (tirado do header da Vercel). Aceita um único IP válido (IPv4/IPv6); qualquer outra
 * coisa cai para `req.ip`. Sem segredo (dev/test) o header é ignorado: qualquer cliente poderia forjá-lo.
 */
export function clientIp(req: RequestLike, env: NodeJS.ProcessEnv = process.env): string {
  if (env.PROXY_SHARED_SECRET?.trim()) {
    const header = req.headers[CLIENT_IP_HEADER];
    if (typeof header === 'string') {
      const value = header.trim();
      if (isIP(value) !== 0) return value;
    }
  }
  return req.ip || 'unknown';
}

/** Chave de throttle: o IP normalizado (IPv6 agrupado por /64, como o padrão do ThrottlerGuard). */
export function throttleTracker(req: RequestLike): string {
  const ip = clientIp(req);
  return isIP(ip) ? normalizeIp(ip) : ip;
}

/** HMAC-SHA256 do IP com `IP_HASH_SALT`: o IP cru nunca é gravado (LGPD). */
export function hashIp(ip: string, env: NodeJS.ProcessEnv = process.env): string {
  let salt = env.IP_HASH_SALT;
  if (!salt) {
    if (env.NODE_ENV === 'production') throw new Error('IP_HASH_SALT ausente: defina um valor aleatório (ADR 0020).');
    salt = 'dev-ip-hash-salt';
  }
  return createHmac('sha256', salt).update(ip).digest('hex');
}
