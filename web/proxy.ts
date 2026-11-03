import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);
// Same name as SESSION_COOKIE in lib/auth (not imported: the proxy stays free of server-only code).
const SESSION_COOKIE = "nabloki_session";

export default function proxy(request: NextRequest) {
  // Fast path: no session cookie on an app page → sign-in page. The API checks the session itself.
  const { pathname, search } = request.nextUrl;
  const app = /^\/(pl|en|de|es|fr|it|pt|nl)\/app(\/|$)/.exec(pathname);
  if (app && !request.cookies.get(SESSION_COOKIE)) {
    const url = new URL(`/${app[1]}/login`, request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return intl(request);
}

export const config = {
  // Skip API routes, creators' tracked links (/r/…), Next internals and files with an extension (images, favicon…)
  matcher: "/((?!api|r/|_next|_vercel|.*\\..*).*)",
};
