import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, generateNonce, REPORTING_ENDPOINTS } from '@/lib/csp';
import { routeDecision } from '@/lib/routes';
import { apiDestination, buildApiHeaders, isApiPath, resolveApiUrl } from '@/lib/api-proxy';

// Redirect é só UX (evita flash da tela privada); a API valida a sessão de verdade.
// A CSP com nonce vale por request (ADR 0018).
// /api/* e /.well-known/* seguem para a API com o segredo do proxy (ADR 0020). Sem CSP nem redirect de login.
function forwardToApi(req: NextRequest) {
  const dest = apiDestination(
    req.nextUrl.pathname,
    req.nextUrl.search,
    resolveApiUrl(process.env.API_URL, process.env.VERCEL_ENV === 'production'),
  );
  if (!dest) return new NextResponse(null, { status: 404 });
  const headers = buildApiHeaders(req.headers, process.env.PROXY_SHARED_SECRET);
  return NextResponse.rewrite(new URL(dest), { request: { headers } });
}

export function proxy(req: NextRequest) {
  if (isApiPath(req.nextUrl.pathname)) return forwardToApi(req);

  const nonce = generateNonce();
  const csp = buildCsp({ nonce, dev: process.env.NODE_ENV === 'development' });

  const r = routeDecision(req.nextUrl.pathname, req.nextUrl.search, req.cookies.has('cp_session'));
  if (r) {
    const redirect = NextResponse.redirect(new URL(r.redirect, req.url));
    redirect.headers.set('Content-Security-Policy', csp);
    redirect.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
    return redirect;
  }

  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  res.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
  return res;
}

export const config = {
  // Inclui /api e /.well-known (encaminhados com o segredo). Exclusões explícitas: `_next/` e favicon;
  // caminhos só parecidos (`/x.php`, `/apix`) levam CSP.
  matcher: ['/((?!_next/|favicon\\.ico$).*)'],
};
