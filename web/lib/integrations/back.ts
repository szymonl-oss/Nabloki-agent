// Mailbox and Slack connections happen in full-page redirects. Whatever goes wrong, the person
// lands back on the integrations screen with a message (?integration=…), never on raw JSON.

/** The interface language: from the signed state, else next-intl's cookie, else Polish. */
export function localeOf(request: Request, fromState?: string | null) {
  if (fromState === "pl" || fromState === "en") return fromState;
  const cookie = /(?:^|;\s*)NEXT_LOCALE=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  return cookie === "en" ? "en" : "pl";
}

/** Back to the client's integrations (or the team settings) with the outcome. */
export function backToIntegrations(request: Request, opts: { locale: string; clientId?: string | null; result: "connected" | "cancelled" | "failed" | "expired" | "unavailable" }) {
  const origin = new URL(request.url).origin;
  return Response.redirect(`${origin}/${opts.locale}/app/${opts.clientId ? `c/${opts.clientId}` : "team"}?integration=${opts.result}`, 302);
}

/** Not signed in any more: sign in, then come back to the integrations screen. */
export function signInFirst(request: Request, locale: string, clientId?: string | null) {
  const origin = new URL(request.url).origin;
  const next = `/${locale}/app/${clientId ? `c/${clientId}` : "team"}`;
  return Response.redirect(`${origin}/${locale}/login?next=${encodeURIComponent(next)}`, 302);
}
