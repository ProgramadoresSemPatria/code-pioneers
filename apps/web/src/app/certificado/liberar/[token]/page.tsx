import type { Metadata } from 'next';
import { releaseRedeemSchema } from '@cp/shared/dto/verify';
import { LiberarForm } from '../LiberarForm';

// O token está na URL: sem Referer em requisições da página e fora de buscadores (o header vem do next.config).
export const metadata: Metadata = {
  title: 'Liberar certificado · Code Pioneers',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const tokenPattern = releaseRedeemSchema.shape.token;

export default async function LiberarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Token malformado: o form mostra a mensagem e nunca chama a API.
  return <LiberarForm token={tokenPattern.safeParse(token).success ? token : null} />;
}
