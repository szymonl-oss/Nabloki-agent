"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { RunSummary } from "@/lib/summary";
import type { Client, Workspace } from "@/lib/workspace";
import type { Onboarding } from "@/lib/workspace/onboarding";

export type ClientRow = Client & { campaigns: number; working: boolean; needsYou: number; lastRun: RunSummary | null };

type Agency = {
  workspace: Workspace | null;
  onboarding: Onboarding | null;
  role: "owner" | "member";
  /** null while loading. */
  clients: ClientRow[] | null;
  /** Plan limits and trial/payment state (lib/billing). */
  access: { enabled: boolean; readOnly: boolean; daysLeft: number | null; reason: string | null; clientLimit: number | null } | null;
  /** The agency's team, for assigning collaborations. */
  members: { email: string; name: string }[];
  reload: () => Promise<void>;
};

const AgencyCtx = createContext<Agency>({ workspace: null, onboarding: null, role: "member", clients: null, access: null, members: [], reload: async () => {} });

const REFRESH_MS = 15000;

/** The signed-in agency and its clients, shared by the sidebar and the pages. */
export function AgencyProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [role, setRole] = useState<"owner" | "member">("member");
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [access, setAccess] = useState<Agency["access"]>(null);
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [members, setMembers] = useState<Agency["members"]>([]);

  useEffect(() => {
    let alive = true;
    fetch("/api/workspaces/current/members", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { members?: Agency["members"] } | null) => alive && d?.members && setMembers(d.members))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const reload = useCallback(async () => {
    try {
      const [ws, cl] = await Promise.all([
        fetch("/api/workspaces/current", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
        fetch("/api/clients", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (ws) {
        setWorkspace(ws.workspace as Workspace);
        setRole(ws.role === "owner" ? "owner" : "member");
        setOnboarding((ws.onboarding as Onboarding | undefined) ?? null);
        setAccess((ws.access as Agency["access"]) ?? null);
      }
      // A failed refresh keeps what's on screen (the "reconnecting" bar says why); it never
      // empties the list, which would look like the account lost its clients.
      if (cl?.clients) setClients(cl.clients as ClientRow[]);
    } catch {
      // Network error: same, keep the last known list.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && reload();
    tick();
    // Counters in the sidebar ("needs you", "working") stay fresh without a reload.
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [reload]);

  return <AgencyCtx.Provider value={{ workspace, onboarding, role, clients, access, members, reload }}>{children}</AgencyCtx.Provider>;
}

export const useAgency = () => useContext(AgencyCtx);
