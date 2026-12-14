import type { LessonView } from '@cp/shared/dto/enrollment';
import { Markdown } from '@/components/Markdown';
import { supportEmbedUrl } from '@/lib/youtube';

type Props = { video: NonNullable<LessonView['video']> };

export function SupportVideo({ video }: Props) {
  const noteId = `apoio-nova-aba-${video.youtubeId}`;
  return (
    <section aria-label="Vídeo de apoio">
      <p className="mb-3 text-[14px] text-muted">
        Vídeo de apoio (opcional). O texto da aula traz todo o conteúdo.
      </p>
      <div className="aspect-video min-h-[200px] w-full overflow-hidden rounded-md bg-surface">
        <iframe
          src={supportEmbedUrl(video.youtubeId)}
          title={video.title}
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
          className="size-full border-0"
        />
      </div>
      <p className="mt-3 text-[14px] text-muted">
        Vídeo: {video.title}, do canal {video.channel}.{' '}
        <a
          href={`https://www.youtube.com/watch?v=${video.youtubeId}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={noteId}
          className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-2 hover:underline"
        >
          Assistir no YouTube
        </a>{' '}
        <span id={noteId} className="text-faint">
          (abre em nova aba)
        </span>
      </p>
      <details className="mt-4 border-t border-line-strong pt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-semibold">
          Guia do vídeo
        </summary>
        <div className="mt-3">
          <Markdown source={video.guide} />
        </div>
      </details>
    </section>
  );
}
