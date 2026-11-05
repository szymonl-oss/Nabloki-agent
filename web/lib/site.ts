/**
 * The site's public address, for links in emails, invitations, notifications and feeds.
 * NEXT_PUBLIC_SITE_URL wins; on Vercel without it, the project's production domain (set by
 * Vercel itself), then this deployment's address. Never "localhost" on a real server.
 */
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || process.env.NEXT_PUBLIC_VERCEL_URL;
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/$/, "");
