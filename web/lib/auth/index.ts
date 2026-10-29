// Accounts: email + password (scrypt), opaque session tokens stored hashed,
// invite-only sign-up, password reset by email.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { kvDelete, kvGet, kvList, kvSet } from "../kv";
import { siteUrl } from "../site";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = "nabloki_session";
const SESSION_DAYS = 30;
const RESET_MINUTES = 60;

export type User = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "admin" | "member";
  createdAt: string;
};
export type PublicUser = Pick<User, "id" | "email" | "name" | "role">;

type Session = { userEmail: string; expiresAt: string };
export type Invite = { code: string; email: string | null; createdBy: string; createdAt: string; usedBy: string | null; usedAt: string | null };
type Reset = { userEmail: string; expiresAt: string };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const toPublic = (u: User): PublicUser => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export const isAdminEmail = (email: string) =>
  (process.env.ADMIN_EMAIL ?? "")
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

export async function register(input: { email: string; password: string; name: string; invite: string | null }) {
  const email = normalizeEmail(input.email);
  if (await getUser(email)) throw new AuthError("email_taken");
  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(problem);

  const admin = isAdminEmail(email);
  let invite: Invite | null = null;
  if (!admin) {
    invite = input.invite ? await kvGet<Invite>("invites", input.invite.trim()) : null;
    if (!invite || invite.usedBy) throw new AuthError("invite_invalid");
    if (invite.email && invite.email !== email) throw new AuthError("invite_other_email");
  }

  const user: User = {
    id: token(9),
    email,
    name: input.name.trim().slice(0, 120),
    passwordHash: await hashPassword(input.password),
    role: admin ? "admin" : "member",
    createdAt: new Date().toISOString(),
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

export const currentUser = (request: Request) => userFromSessionToken(readCookie(request, SESSION_COOKIE));

export function sessionCookie(raw: string | null) {
  const secure = siteUrl.startsWith("https://") ? "; Secure" : "";
  if (!raw) return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  return `${SESSION_COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}`;
}

// ---- Invites ----

export async function createInvite(createdBy: string, email: string | null) {
  const invite: Invite = {
    code: token(9),
    email: email ? normalizeEmail(email) : null,
    createdBy,
    createdAt: new Date().toISOString(),
    usedBy: null,
    usedAt: null,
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
