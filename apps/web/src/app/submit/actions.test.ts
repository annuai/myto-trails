// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const createDraft = vi.fn();
vi.mock("@/server/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/server/db/client", () => ({ getSql: () => "sql" }));
vi.mock("@/server/submissions/service", () => ({ createDraft: (...a: unknown[]) => createDraft(...a) }));

const { startFromEditorAction } = await import("./actions");
const id = "2f1c0b9e-5d0a-4c3e-9b8a-1f2e3d4c5b6a";

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue({ id: "u", confirmed: true });
  createDraft.mockReset().mockResolvedValue({ ok: true, id: "d1" });
});

describe("startFromEditorAction", () => {
  it("starts the draft under the handoff id, so a repeat finds the same one", async () => {
    expect(await startFromEditorAction(id)).toEqual({ ok: true, draftId: "d1" });
    expect(createDraft).toHaveBeenCalledWith("sql", { userId: "u", clientId: id });
  });
  it.each([null, { id: "u", confirmed: false }])("asks %j to sign in without touching the database", async (user) => {
    getCurrentUser.mockResolvedValue(user);
    expect(await startFromEditorAction(id)).toEqual({ ok: false, reason: "signed_out" });
    expect(createDraft).not.toHaveBeenCalled();
  });
  it.each(["too_many_drafts", "invalid"])("passes on %s", async (reason) => {
    createDraft.mockResolvedValue({ ok: false, reason });
    expect(await startFromEditorAction(id)).toEqual({ ok: false, reason });
  });
});
