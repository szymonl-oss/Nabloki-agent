// Accounts: email + password (scrypt), opaque session tokens stored hashed,
// sign-up by invitation (or open, with email confirmation), password reset by email.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { kvDelete, kvEntries, kvGet, kvList, kvSet } from "../kv";
import { siteUrl } from "../site";
import { createClient, createWorkspace, type WorkspaceKind } from "../workspace";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = "nabloki_session";
const SESSION_DAYS = 30;
const RESET_MINUTES = 60;

export type User = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  /** Platform role: admins manage platform invitations. */
  role: "admin" | "member";
  createdAt: string;
  /** The agency this person works in, and their role there. */
  workspaceId?: string;
  workspaceRole?: "owner" | "member";
  /** Set when the address is confirmed; unset (older or invited accounts) counts as confirmed. */
  emailVerifiedAt?: string | null;
};
export type PublicUser = Pick<User, "id" | "email" | "name" | "role" | "workspaceId" | "workspaceRole" | "emailVerifiedAt">;

type Session = { userEmail: string; expiresAt: string };
export type Invite = {
  code: string;
  email: string | null;
  createdBy: string;
  createdAt: string;
  usedBy: string | null;
  usedAt: string | null;
  /** Set when a workspace owner invites a teammate; unset for a new agency. */
  workspaceId?: string | null;
};
type Reset = { userEmail: string; expiresAt: string };
type Verification = { userEmail: string; expiresAt: string };
const VERIFY_HOURS = 48;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const toPublic = (u: User): PublicUser => ({ id: u.id, email: u.email, name: u.name, role: u.role, workspaceId: u.workspaceId, workspaceRole: u.workspaceRole, emailVerifiedAt: u.emailVerifiedAt });

export const isAdminEmail = (email: string) =>
  (process.env.ADMIN_EMAIL || "")
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter(Boolean)
    .includes(normalizeEmail(email));

// ---- Passwords ----

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [alg, saltHex, keyHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}

export const passwordProblem = (pw: string) => (pw.length < 10 ? "password_too_short" : pw.length > 200 ? "password_too_long" : null);

// ---- Users ----

export const getUser = (email: string) => kvGet<User>("users", normalizeEmail(email));
export const listUsers = () => kvList<User>("users");

export class AuthError extends Error {}

/** Anyone may sign up (no invitation) when the flag is on and confirmation emails can go out. */
export async function openSignupEnabled() {
  if (process.env.NABLOKI_OPEN_SIGNUP !== "1") return false;
  const { mailerConfigured } = await import("../outreach/mailer");
  return mailerConfigured();
}

export async function register(input: {
  email: string;
  password: string;
  name: string;
  invite: string | null;
  /** Open sign-up: a brand or shop, or an agency. */
  kind?: WorkspaceKind;
  /** The company name, and for a brand its website (which becomes its one client). */
  company?: string | null;
  url?: string | null;
}) {
  const email = normalizeEmail(input.email);
  if (await getUser(email)) throw new AuthError("email_taken");
  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(problem);

  const admin = isAdminEmail(email);
  let invite: Invite | null = null;
  let open = false;
  if (!admin) {
    invite = input.invite ? await kvGet<Invite>("invites", input.invite.trim()) : null;
    if (input.invite && (!invite || invite.usedBy)) throw new AuthError("invite_invalid");
    if (!invite) {
      if (!(await openSignupEnabled())) throw new AuthError("invite_invalid");
      open = true;
    }
    if (invite?.email && invite.email !== email) throw new AuthError("invite_other_email");
  }

  const name = input.name.trim().slice(0, 120);
  const kind: WorkspaceKind = input.kind ?? "agency";
  if (open && kind === "brand" && !input.url) throw new AuthError("url_required");
  // A teammate invite joins that agency; anything else starts a new one.
  const joining = invite?.workspaceId ?? null;
  let workspaceId = joining;
  if (!workspaceId) {
    const company = input.company?.trim();
    // Self sign-ups confirm their email before anything goes out, but only when the app can
    // send that email: without a mailbox the account would stay read-only for good.
    const ws = await createWorkspace(company || (kind === "brand" ? name : `${name}: agencja`), { kind, unverified: open && (await canSendSystemMail()) });
    workspaceId = ws.id;
    // A brand is its own (only) client, so its campaigns have a home from the start.
    if (kind === "brand" && input.url) await createClient({ workspaceId, name: company || name, url: input.url });
  }
  const user: User = {
    id: token(9),
    email,
    name,
    passwordHash: await hashPassword(input.password),
    role: admin ? "admin" : "member",
    createdAt: new Date().toISOString(),
    workspaceId,
    workspaceRole: joining ? "member" : "owner",
    // Open sign-ups confirm their address; invited people and admins are trusted already.
    ...(open ? { emailVerifiedAt: null } : {}),
  };
  await kvSet("users", email, user);
  if (invite) await kvSet("invites", invite.code, { ...invite, usedBy: email, usedAt: user.createdAt });
  return user;
}

export async function authenticate(email: string, password: string) {
  const user = await getUser(email);
  // Verify against a dummy hash too, so response time doesn't reveal which emails exist.
  const ok = await verifyPassword(password, user?.passwordHash ?? "scrypt$00$00");
  return ok && user ? user : null;
}

// ---- Sessions ----

export async function createSession(user: User) {
  const raw = token();
  await kvSet<Session>("sessions", sha256(raw), {
    userEmail: user.email,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
  });
  return raw;
}

export async function userFromSessionToken(raw: string | null | undefined): Promise<User | null> {
  if (!raw) return null;
  const session = await kvGet<Session>("sessions", sha256(raw));
  if (!session) return null;
  if (new Date(session.expiresAt) < new Date()) {
    await kvDelete("sessions", sha256(raw));
    return null;
  }
  return getUser(session.userEmail);
}

export const destroySession = (raw: string) => kvDelete("sessions", sha256(raw));

/** Signs a person out everywhere (new password, removed from the team), optionally keeping this browser. */
export async function endSessionsOf(email: string, keepRaw?: string | null) {
  const keep = keepRaw ? sha256(keepRaw) : null;
  const who = normalizeEmail(email);
  for (const { id, data } of await kvEntries<Session>("sessions")) if (data.userEmail === who && id !== keep) await kvDelete("sessions", id);
}

export function readCookie(request: Request, name: string) {
  return (
    request.headers
      .get("cookie")
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? null
  );
}

export async function currentUser(request: Request) {
  const user = await userFromSessionToken(readCookie(request, SESSION_COOKIE));
  // Accounts from before agencies existed get their workspace on first use.
  if (user && !user.workspaceId) {
    const { migrateUser } = await import("../workspace/migrate");
    return migrateUser(user);
  }
  return user;
}

export const saveUser = (user: User) => kvSet("users", user.email, user);

export function sessionCookie(raw: string | null) {
  const secure = siteUrl.startsWith("https://") ? "; Secure" : "";
  if (!raw) return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  return `${SESSION_COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}`;
}

// ---- Invites ----

export async function createInvite(createdBy: string, email: string | null, workspaceId: string | null = null) {
  const invite: Invite = {
    code: token(9),
    email: email ? normalizeEmail(email) : null,
    createdBy,
    createdAt: new Date().toISOString(),
    usedBy: null,
    usedAt: null,
    workspaceId,
  };
  await kvSet("invites", invite.code, invite);
  return invite;
}

export const listInvites = () => kvList<Invite>("invites");
export const inviteLink = (code: string, locale: string) => `${siteUrl}/${locale}/register?invite=${code}`;

// ---- Password reset ----

export async function createReset(email: string) {
  const user = await getUser(email);
  if (!user) return null;
  const raw = token();
  await kvSet<Reset>("resets", sha256(raw), { userEmail: user.email, expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000).toISOString() });
  return raw;
}

export async function resetPassword(raw: string, password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new AuthError(problem);
  const reset = await kvGet<Reset>("resets", sha256(raw));
  if (!reset || new Date(reset.expiresAt) < new Date()) throw new AuthError("reset_invalid");
  const user = await getUser(reset.userEmail);
  if (!user) throw new AuthError("reset_invalid");
  await kvSet("users", user.email, { ...user, passwordHash: await hashPassword(password) });
  await kvDelete("resets", sha256(raw));
  // Whoever had the old password is signed out on every device.
  await endSessionsOf(user.email);
}

// ---- Email confirmation (open sign-up) ----

export async function createVerification(user: Pick<User, "email">) {
  const raw = token();
  await kvSet<Verification>("verifications", sha256(raw), { userEmail: user.email, expiresAt: new Date(Date.now() + VERIFY_HOURS * 3_600_000).toISOString() });
  return raw;
}

export const verificationLink = (raw: string, locale: string) => `${siteUrl}/${locale}/verify?token=${raw}`;

/** Confirms the address; the owner's account then works (it was read-only until now). */
export async function verifyEmail(raw: string) {
  const v = await kvGet<Verification>("verifications", sha256(raw));
  if (!v || new Date(v.expiresAt) < new Date()) throw new AuthError("verify_invalid");
  const user = await getUser(v.userEmail);
  if (!user) throw new AuthError("verify_invalid");
  const verified = { ...user, emailVerifiedAt: new Date().toISOString() };
  await kvSet("users", user.email, verified);
  await kvDelete("verifications", sha256(raw));
  if (user.workspaceId && user.workspaceRole === "owner") {
    const { updateWorkspace } = await import("../workspace");
    await updateWorkspace(user.workspaceId, { unverified: false });
  }
  return verified;
}

/** Sends the confirmation link (open sign-up). */
/** The confirmation email, in the person's interface language (the first thing they get from us). */
const VERIFY_TEXT: Record<string, { subject: string; body: (name: string, hours: number, link: string) => string }> = {
  pl: { subject: "Potwierdź adres e-mail w Nabloki", body: (n, h, l) => `Cześć ${n}!\n\nPotwierdź adres, żeby agent mógł zacząć pracę (link działa ${h} godziny):\n\n${l}\n\nJeśli to nie Ty zakładałeś konto, zignoruj tę wiadomość.` },
  en: { subject: "Confirm your email for Nabloki", body: (n, h, l) => `Hi ${n}!\n\nConfirm your address so the agent can start working (the link works for ${h} hours):\n\n${l}\n\nIf you didn't sign up, ignore this email.` },
  de: { subject: "Bestätige deine E-Mail-Adresse für Nabloki", body: (n, h, l) => `Hallo ${n}!\n\nBestätige deine Adresse, damit der Agent loslegen kann (der Link gilt ${h} Stunden):\n\n${l}\n\nWenn du dich nicht angemeldet hast, ignoriere diese E-Mail einfach.` },
  es: { subject: "Confirma tu correo para Nabloki", body: (n, h, l) => `¡Hola, ${n}!\n\nConfirma tu dirección para que el agente pueda empezar a trabajar (el enlace es válido durante ${h} horas):\n\n${l}\n\nSi no te has registrado, ignora este correo.` },
  fr: { subject: "Confirmez votre adresse e-mail pour Nabloki", body: (n, h, l) => `Bonjour ${n},\n\nConfirmez votre adresse pour que l’agent puisse commencer à travailler (le lien est valable ${h} heures) :\n\n${l}\n\nSi vous ne vous êtes pas inscrit, ignorez cet e-mail.` },
  it: { subject: "Conferma la tua email per Nabloki", body: (n, h, l) => `Ciao ${n}!\n\nConferma il tuo indirizzo così l’agente può iniziare a lavorare (il link vale ${h} ore):\n\n${l}\n\nSe non ti sei registrato tu, ignora questa email.` },
  pt: { subject: "Confirme o seu e-mail na Nabloki", body: (n, h, l) => `Olá, ${n}!\n\nConfirme o seu endereço para que o agente possa começar a trabalhar (a ligação é válida durante ${h} horas):\n\n${l}\n\nSe não foi você que criou a conta, ignore este e-mail.` },
  nl: { subject: "Bevestig je e-mailadres voor Nabloki", body: (n, h, l) => `Hoi ${n}!\n\nBevestig je adres zodat de agent aan de slag kan (de link is ${h} uur geldig):\n\n${l}\n\nHeb je je niet aangemeld? Negeer dan deze e-mail.` },
};

export async function sendVerification(user: Pick<User, "email" | "name">, locale: string) {
  const { sendMail } = await import("../outreach/mailer");
  const text = VERIFY_TEXT[locale] ?? VERIFY_TEXT.en;
  const link = verificationLink(await createVerification(user), VERIFY_TEXT[locale] ? locale : "en");
  await sendMail({ to: user.email, fromName: "Nabloki", subject: text.subject, text: text.body(user.name, VERIFY_HOURS, link) });
}

// ---- Brute-force protection (per IP + email, in memory) ----

const attempts = new Map<string, number[]>();
export function tooManyAttempts(key: string, limit = 10, windowMs = 15 * 60_000) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  attempts.set(key, recent);
  return recent.length > limit;
}

async function canSendSystemMail() {
  const { mailerConfigured } = await import("../outreach/mailer");
  return mailerConfigured();
}
