// "Connect Google / Microsoft": OAuth for a mailbox, so the negotiator sends and reads
// mail from the client's own address without passwords. Needs the agency platform's
// OAuth app keys (GOOGLE_CLIENT_ID/SECRET, MICROSOFT_CLIENT_ID/SECRET).
import { randomBytes } from "node:crypto";
import { sign, verifySigned } from "../crypto";
import type { MailAccount } from "../outreach/mailer";
import type { OAuthSecret } from "./index";

export type OAuthProvider = "google" | "microsoft";

type ProviderConfig = {
  authUrl: string;
  tokenUrl: () => string;
  scope: string;
  clientId: () => string | undefined;
  clientSecret: () => string | undefined;
  extraAuthParams: Record<string, string>;
  smtp: { host: string; port: number };
  imap: { host: string; port: number };
};

export const PROVIDERS: Record<OAuthProvider, ProviderConfig> = {
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: () => process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
    scope: "openid email https://mail.google.com/",
    clientId: () => process.env.GOOGLE_CLIENT_ID,
    clientSecret: () => process.env.GOOGLE_CLIENT_SECRET,
    extraAuthParams: { access_type: "offline", prompt: "consent" },
    smtp: { host: "smtp.gmail.com", port: 465 },
    imap: { host: "imap.gmail.com", port: 993 },
  },
  microsoft: {
    authUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: () => process.env.MICROSOFT_TOKEN_URL || "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "openid email offline_access https://outlook.office.com/SMTP.Send https://outlook.office.com/IMAP.AccessAsUser.All",
    clientId: () => process.env.MICROSOFT_CLIENT_ID,
    clientSecret: () => process.env.MICROSOFT_CLIENT_SECRET,
    extraAuthParams: { prompt: "select_account" },
    smtp: { host: "smtp.office365.com", port: 587 },
    imap: { host: "outlook.office365.com", port: 993 },
  },
};

export const oauthAvailable = (p: OAuthProvider) => Boolean(PROVIDERS[p].clientId() && PROVIDERS[p].clientSecret());

export const redirectUri = (origin: string, p: OAuthProvider) => `${(process.env.NEXT_PUBLIC_SITE_URL || origin).replace(/\/$/, "")}/api/integrations/oauth/${p}/callback`;

type State = { ws: string; client: string | null; user: string; exp: number; n: string; locale: string };

const STATE_TTL_MS = 10 * 60 * 1000;

/** Short-lived, signed and tied to the person who started the flow. */
export const signedState = (state: Omit<State, "exp" | "n">) => sign(Buffer.from(JSON.stringify({ ...state, exp: Date.now() + STATE_TTL_MS, n: randomBytes(8).toString("hex") })).toString("base64url"));

export function authorizeUrl(p: OAuthProvider, origin: string, state: Omit<State, "exp" | "n">) {
  const cfg = PROVIDERS[p];
  const signed = signedState(state);
  const params = new URLSearchParams({
    client_id: cfg.clientId()!,
    redirect_uri: redirectUri(origin, p),
    response_type: "code",
    scope: cfg.scope,
    state: signed,
    ...cfg.extraAuthParams,
  });
  return `${cfg.authUrl}?${params}`;
}

/** The state from the callback, if it's ours, fresh and for this person. */
export function readState(value: string | null, userId: string): State | null {
  const payload = value ? verifySigned(value) : null;
  if (!payload) return null;
  try {
    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as State;
    return state.exp > Date.now() && state.user === userId ? state : null;
  } catch {
    return null;
  }
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string };

async function tokenRequest(p: OAuthProvider, body: Record<string, string>): Promise<TokenResponse> {
  const cfg = PROVIDERS[p];
  const res = await fetch(cfg.tokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId()!, client_secret: cfg.clientSecret()!, ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) throw new Error(json.error_description || json.error || `token ${res.status}`);
  return json;
}

/** The address from the ID token (we only read our own token from the provider, over TLS). */
function emailFromIdToken(idToken: string | undefined) {
  if (!idToken) return null;
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string; preferred_username?: string };
    return (claims.email ?? claims.preferred_username ?? null)?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export async function exchangeCode(p: OAuthProvider, code: string, origin: string): Promise<OAuthSecret> {
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri(origin, p) });
  const email = emailFromIdToken(t.id_token);
  if (!t.refresh_token || !email) throw new Error("missing_refresh_token_or_email");
  return { email, refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000 };
}

/** A usable access token: the stored one while it's fresh, otherwise a refreshed one. */
export async function freshToken(p: OAuthProvider, secret: OAuthSecret): Promise<{ secret: OAuthSecret; changed: boolean }> {
  if (secret.accessToken && secret.expiresAt - Date.now() > 60_000) return { secret, changed: false };
  const t = await tokenRequest(p, { grant_type: "refresh_token", refresh_token: secret.refreshToken });
  return {
    secret: { ...secret, accessToken: t.access_token, refreshToken: t.refresh_token ?? secret.refreshToken, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000 },
    changed: true,
  };
}

export function oauthMailAccount(p: OAuthProvider, secret: OAuthSecret): MailAccount {
  const cfg = PROVIDERS[p];
  return { host: cfg.smtp.host, port: cfg.smtp.port, imapHost: cfg.imap.host, imapPort: cfg.imap.port, user: secret.email, from: secret.email, auth: { accessToken: secret.accessToken! } };
}
