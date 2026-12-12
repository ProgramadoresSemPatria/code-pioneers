import type { IntegrityEventsInput } from '@cp/shared/dto/integrity';

export type ClientEvent = IntegrityEventsInput['events'][number];

const BATCH = 50;
const ENDPOINT = '/api/integrity-events';

export function createIntegrityQueue(o: { send: (body: string) => boolean | Promise<unknown> }) {
  let items: ClientEvent[] = [];

  return {
    push(e: ClientEvent): void {
      items.push(e);
    },
    flush(): void {
      const pending = items;
      items = [];
      for (let i = 0; i < pending.length; i += BATCH) {
        const body = JSON.stringify({ events: pending.slice(i, i + BATCH) });
        try {
          const r = o.send(body);
          if (r instanceof Promise) r.catch(() => undefined);
        } catch {
          // falha de envio nunca quebra a tela
        }
      }
    },
    size(): number {
      return items.length;
    },
  };
}

export function beaconSend(body: string): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) return true;
    }
  } catch {
    // cai no fetch
  }
  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json' },
      keepalive: true,
      credentials: 'include',
    }).catch(() => undefined);
  } catch {
    // ignorado
  }
  return false;
}
