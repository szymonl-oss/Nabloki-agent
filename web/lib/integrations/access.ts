import { requireClient, requireWorkspace } from "../auth/access";

/** Workspace access, plus the client when one is given (it must be this agency's). */
export async function requireScope(request: Request, clientId: string | null) {
  return clientId ? requireClient(request, clientId) : requireWorkspace(request);
}
