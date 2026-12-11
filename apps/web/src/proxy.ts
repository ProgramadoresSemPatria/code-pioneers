import { NextResponse, type NextRequest } from 'next/server';
import { routeDecision } from '@/lib/routes';

// Só UX (evita flash da tela privada); a API valida a sessão de verdade.
export function proxy(req: NextRequest) {
  const r = routeDecision(req.nextUrl.pathname, req.nextUrl.search, req.cookies.has('cp_session'));
  return r ? NextResponse.redirect(new URL(r.redirect, req.url)) : NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next|\\.well-known|.*\\..*).*)'],
};
