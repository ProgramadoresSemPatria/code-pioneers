'use client';

import { useEffect, useRef, useState } from 'react';
import { lessonProgressResultSchema } from '@cp/shared/dto/enrollment';
import { Alert } from '@/components/ui/Alert';
import { api } from '@/lib/api';
import {
  createWatchTracker,
  embedUrl,
  parsePlayerMessage,
  youtubeId,
} from '@/lib/youtube';

const FLUSH_MS = 15_000;
const LISTEN_MS = 250;
const LISTEN_TRIES = 40;

function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Props = {
  lessonId: string;
  durationSec: number;
  contentUrl: string | null;
  initialSeconds: number;
  title: string;
  onCompleted: () => void;
};

export function VideoPlayer({ contentUrl, ...rest }: Props) {
  const id = contentUrl ? youtubeId(contentUrl) : null;
  if (!id) return <Alert tone="danger">Vídeo indisponível.</Alert>;
  return <Player videoId={id} {...rest} />;
}

function Player({
  videoId,
  lessonId,
  durationSec,
  initialSeconds,
  title,
  onCompleted,
}: Omit<Props, 'contentUrl'> & { videoId: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => embedUrl(videoId, window.location.origin));
  const [watched, setWatched] = useState(initialSeconds);
  const onCompletedRef = useRef(onCompleted);
  useEffect(() => {
    onCompletedRef.current = onCompleted;
  }, [onCompleted]);

  const tracker = useRef(createWatchTracker(initialSeconds, durationSec));
  const sent = useRef(initialSeconds);
  const done = useRef(false);
  const inflight = useRef(false);
  const heard = useRef(false);
  const retry = useRef<number | null>(null);

  useEffect(() => {
    let lastTime = 0;
    let lastPlaying = false;
    const path = `/lessons/${encodeURIComponent(lessonId)}/progress`;

    function onMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const upd = parsePlayerMessage(e.origin, e.data);
      if (!upd) return;
      heard.current = true;
      if (upd.currentTime !== undefined) lastTime = upd.currentTime;
      if (upd.playing !== undefined) lastPlaying = upd.playing;
      tracker.current.update(lastTime, lastPlaying);
      setWatched(tracker.current.seconds());
    }

    async function flush() {
      const seconds = tracker.current.seconds();
      if (done.current || inflight.current || seconds === sent.current) return;
      inflight.current = true;
      try {
        const res = await api(path, {
          method: 'POST',
          body: JSON.stringify({ watchedSeconds: seconds }),
          schema: lessonProgressResultSchema,
        });
        sent.current = seconds;
        if (res.completed && !done.current) {
          done.current = true;
          onCompletedRef.current();
        }
      } catch {
        // tenta de novo no próximo ciclo
      } finally {
        inflight.current = false;
      }
    }

    function flushBeacon() {
      const seconds = tracker.current.seconds();
      if (done.current || seconds === sent.current) return;
      sent.current = seconds;
      void fetch('/api' + path, {
        method: 'POST',
        keepalive: true,
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ watchedSeconds: seconds }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json: unknown) => {
          const parsed = lessonProgressResultSchema.safeParse(json);
          if (parsed.success && parsed.data.completed && !done.current) {
            done.current = true;
            onCompletedRef.current();
          }
        })
        .catch(() => undefined);
    }

    function onVisibility() {
      if (document.visibilityState === 'hidden') flushBeacon();
    }

    window.addEventListener('message', onMessage);
    window.addEventListener('pagehide', flushBeacon);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => void flush(), FLUSH_MS);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('pagehide', flushBeacon);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
      flushBeacon();
    };
  }, [lessonId]);

  // A API do player reenvia `listening` (com id e channel) até ele responder.
  function listen() {
    if (retry.current !== null) window.clearInterval(retry.current);
    let tries = 0;
    const origin = new URL(src).origin;
    const send = () => {
      const win = iframeRef.current?.contentWindow;
      if (!win || heard.current || tries >= LISTEN_TRIES) {
        if (retry.current !== null) window.clearInterval(retry.current);
        retry.current = null;
        return;
      }
      tries += 1;
      win.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), origin);
    };
    send();
    retry.current = window.setInterval(send, LISTEN_MS);
  }

  useEffect(
    () => () => {
      if (retry.current !== null) window.clearInterval(retry.current);
    },
    [],
  );

  return (
    <div>
      <div className="aspect-video min-h-[200px] w-full overflow-hidden rounded-md bg-surface">
        <iframe
          ref={iframeRef}
          src={src}
          title={title}
          onLoad={listen}
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
          className="size-full border-0"
        />
      </div>
      <p className="mt-3 text-[14px] font-medium tabular-nums">
        Assistido: {clock(watched)} de {clock(durationSec)}
      </p>
      <p className="mt-1 text-[13px] text-muted">Assista a pelo menos 80% para continuar.</p>
    </div>
  );
}
