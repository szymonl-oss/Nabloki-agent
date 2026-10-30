import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun } from "@/lib/agent/pipeline";
import { createInvite } from "@/lib/auth";
import { createShare } from "@/lib/share";
import { createClient, createWorkspace, getWorkspace, updateWorkspace } from "@/lib/workspace";
import { onboardingStatus } from "@/lib/workspace/onboarding";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-onboarding-"));
  process.env.NABLOKI_DEMO = "1";
});

describe("getting started", () => {
  it("is worked out from what the agency has done", async () => {
    const ws = await createWorkspace("Studio Fala");
    expect(await onboardingStatus(ws)).toEqual({ brand: false, client: false, mailbox: false, campaign: false, share: false, team: false, welcomed: false, hidden: false });

    await updateWorkspace(ws.id, { brandColor: "#0ea5e9" });
    const client = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    const run = await createNewRun({ url: client.url, brief: "", locale: "pl", workspaceId: ws.id, clientId: client.id });
    await createShare({ runId: run.id, workspaceId: ws.id, createdBy: "anna@fala.pl", showPrices: false, showResults: true });
    await createInvite("anna@fala.pl", "kuba@fala.pl", ws.id);
    await updateWorkspace(ws.id, { onboardedAt: new Date().toISOString() });

    const after = await onboardingStatus((await getWorkspace(ws.id))!);
    expect(after).toEqual({ brand: true, client: true, mailbox: false, campaign: true, share: true, team: true, welcomed: true, hidden: false });
  });

  it("other agencies' work doesn't count", async () => {
    const mine = await createWorkspace("Studio Fala");
    const other = await createWorkspace("Inna Agencja");
    await createClient({ workspaceId: other.id, name: "Lumi", url: "https://lumi.pl" });
    await createInvite("x@inna.pl", null, other.id);
    const status = await onboardingStatus(mine);
    expect(status.client).toBe(false);
    expect(status.team).toBe(false);
  });
});
