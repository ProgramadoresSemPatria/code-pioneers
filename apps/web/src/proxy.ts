import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, generateNonce } from '@/lib/csp';
import { routeDecision } from '@/lib/routes';

// Redirect é só UX (evita flash da tela privada); a API valida a sessão de verdade.
// A CSP com nonce vale por request (ADR 0018).
export function proxy(req: NextRequest) {
  const nonce = generateNonce();
  const csp = buildCsp({ nonce, dev: process.env.NODE_ENV === 'development' });

  const r = routeDecision(req.nextUrl.pathname, req.nextUrl.search, req.cookies.has('cp_session'));
  if (r) {
    const redirect = NextResponse.redirect(new URL(r.redirect, req.url));
    redirect.headers.set('Content-Security-Policy', csp);
    return redirect;
  }

  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = {
  // Exclusões explícitas: caminhos com ponto (`/x.php`) ou só parecidos com `api`/`_next` também levam CSP.
  matcher: ['/((?!api/|_next/|\\.well-known/|favicon\\.ico$).*)'],
};
