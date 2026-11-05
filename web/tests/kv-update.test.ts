import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createWorkspace, getWorkspace, updateWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-kv-"));
});

describe("saving a workspace", () => {
  it("two saves at the same moment both stick", async () => {
    const ws = await createWorkspace("Szef: agencja");
    // The app saves the time zone on load while the person saves the agency name.
    await Promise.all([updateWorkspace(ws.id, { timeZone: "Europe/Warsaw" }), updateWorkspace(ws.id, { name: "Agencja Testowa" }), updateWorkspace(ws.id, { brandColor: "#123456" })]);
    expect(await getWorkspace(ws.id)).toMatchObject({ name: "Agencja Testowa", timeZone: "Europe/Warsaw", brandColor: "#123456" });
  });

  it("a missing workspace stays missing", async () => {
    expect(await updateWorkspace("nope", { name: "X" })).toBeNull();
    expect(await getWorkspace("nope")).toBeNull();
  });
});
