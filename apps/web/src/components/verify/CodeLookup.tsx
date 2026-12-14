import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

/** Form GET sem JS: /verify?code=… redireciona para /verify/<código normalizado na API>. */
export function CodeLookup() {
  return (
    <form action="/verify" method="get" className="mt-8 flex flex-col gap-5">
      <Field
        id="code"
        name="code"
        label="Código do certificado"
        hint="Exemplo: TLFS26-ABCD-EFGH-JKMN"
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        required
      />
      <Button type="submit" className="w-full">
        Verificar certificado
      </Button>
    </form>
  );
}
