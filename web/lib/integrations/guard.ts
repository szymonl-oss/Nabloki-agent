// The server connects to hosts people type in (SMTP/IMAP), so private and local
// addresses are refused unless the installation allows them (self-hosting, tests).
import { isIP } from "node:net";

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^f[cd]/i, /^fe80/i];

export function allowedMailHost(host: string) {
  if (process.env.NABLOKI_ALLOW_PRIVATE_HOSTS === "1") return true;
  const h = host.trim().toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (isIP(h)) return !PRIVATE.some((re) => re.test(h));
  return h.includes(".");
}

export const validShopDomain = (d: string) => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(d.trim().toLowerCase());
export const validSlackWebhook = (u: string) => /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/.test(u.trim());
