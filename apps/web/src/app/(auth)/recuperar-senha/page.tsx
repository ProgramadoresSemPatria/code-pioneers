import type { Metadata } from 'next';
import { RecoverForm } from './RecoverForm';

export const metadata: Metadata = { title: 'Recuperar acesso · Code Pioneers' };

export default function RecuperarSenhaPage() {
  return <RecoverForm />;
}
