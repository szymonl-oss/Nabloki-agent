import type { Run } from "../agent/schemas";
import { getRun } from "../store";
import { currentUser, type User } from "./index";

const deny = (status: number, error: string) => Response.json({ error }, { status });

export async function requireUser(request: Request): Promise<User | Response> {
  return (await currentUser(request)) ?? deny(401, "unauthorized");
}

/** The run, if the signed-in person owns it (admins can open any run). 404 otherwise, to not leak ids. */
export async function requireRun(request: Request, id: string): Promise<{ user: User; run: Run } | Response> {
  const user = await currentUser(request);
  if (!user) return deny(401, "unauthorized");
  const run = await getRun(id);
  if (!run || (run.ownerId !== user.id && user.role !== "admin")) return deny(404, "not_found");
  return { user, run };
}
