import type { CSSProperties, ElementType, ReactNode } from 'react';

type Props = {
  /** Posição na sequência: atraso de i × 70 ms. */
  i: number;
  as?: ElementType;
  children: ReactNode;
  className?: string;
};

export function Reveal({ i, as: Tag = 'div', children, className }: Props) {
  return (
    <Tag
      className={['cp-reveal', className].filter(Boolean).join(' ')}
      style={{ '--i': i } as CSSProperties}
    >
      {children}
    </Tag>
  );
}
