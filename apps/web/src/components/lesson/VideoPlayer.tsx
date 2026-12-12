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

  useEffect(() => {
    let lastTime = 0;
    let lastPlaying = false;
    const path = `/lessons/${lessonId}/progress`;

    function onMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const upd = parsePlayerMessage(e.origin, e.data);
      if (!upd) return;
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

    window.addEventListener('message', onMessage);
    const timer = window.setInterval(() => void flush(), FLUSH_MS);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
      const seconds = tracker.current.seconds();
      if (!done.current && seconds !== sent.current) {
        sent.current = seconds;
        void fetch('/api' + path, {
          method: 'POST',
          keepalive: true,
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ watchedSeconds: seconds }),
        }).catch(() => undefined);
      }
    };
  }, [lessonId]);

  function listen() {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening' }), new URL(src).origin);
  }

  return (
    <div>
      <div className="aspect-video w-full overflow-hidden rounded-md bg-surface">
        <iframe
          ref={iframeRef}
          src={src}
          title={title}
          onLoad={listen}
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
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
