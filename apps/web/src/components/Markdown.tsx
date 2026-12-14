import type { ComponentPropsWithoutRef, ElementType } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';

/** react-markdown passa `node` aos componentes; não vai para o DOM. */
function omitNode<P extends object>(props: P): Omit<P, 'node'> {
  const rest = { ...props } as Record<string, unknown>;
  delete rest.node;
  return rest as Omit<P, 'node'>;
}

/** Títulos do markdown descem um nível: o h1 da página é o título da aula. */
function heading(Tag: 'h2' | 'h3' | 'h4' | 'h5' | 'h6') {
  return function Heading(props: ComponentPropsWithoutRef<'h2'>) {
    const T = Tag as ElementType;
    return <T {...omitNode(props)} />;
  };
}

const components: Components = {
  h1: heading('h2'),
  h2: heading('h3'),
  h3: heading('h4'),
  h4: heading('h5'),
  h5: heading('h6'),
  h6: heading('h6'),
  // Código longo rola na horizontal: sem foco, quem usa só o teclado não consegue rolar (WCAG 2.1.1).
  pre(props) {
    return <pre tabIndex={0} {...omitNode(props)} />;
  },
  a(props) {
    const { href, children, ...rest } = omitNode(props);
    // O urlTransform zera esquemas perigosos para "": sem destino, vira texto.
    if (!href) return <span>{children}</span>;
    const external = typeof href === 'string' && /^https?:\/\//i.test(href);
    return (
      <a href={href} {...rest} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {children}
      </a>
    );
  },
};

/**
 * Markdown sem HTML cru (`skipHtml`, sem rehype-raw). O urlTransform padrão do react-markdown
 * já zera `javascript:` e similares.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div
      className={[
        'max-w-[68ch] text-[16px] leading-[1.75] text-text',
        '[&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:leading-tight [&_h2]:tracking-[-0.01em]',
        '[&_h3]:mt-8 [&_h3]:font-display [&_h3]:text-xl [&_h3]:font-semibold',
        '[&_h4]:mt-6 [&_h4]:text-base [&_h4]:font-semibold',
        '[&_p]:mt-4 [&_p]:text-muted',
        '[&_ul]:mt-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:text-muted [&_ol]:mt-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:text-muted [&_li]:mt-1.5',
        '[&_a]:font-medium [&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2',
        '[&_strong]:font-semibold [&_strong]:text-text',
        '[&_code]:rounded [&_code]:bg-white/[0.07] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[0.9em] [&_code]:text-text',
        '[&_pre]:mt-5 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-surface [&_pre]:p-4 [&_pre]:text-[14px] [&_pre]:leading-relaxed',
        '[&_pre_code]:bg-transparent [&_pre_code]:p-0',
        '[&_blockquote]:mt-4 [&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-4 [&_blockquote]:text-muted',
        '[&_hr]:my-8 [&_hr]:border-line',
      ].join(' ')}
    >
      <ReactMarkdown skipHtml components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
