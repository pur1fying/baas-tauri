import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  LocalWorkflowCommandInvoker,
  LocalWorkflowCommandResponse,
} from "@/features/auto-fight/api/localWorkflows";
import { useAutoFightAuthoringStore } from "@/store/useAutoFightAuthoringStore";

const store = useAutoFightAuthoringStore;

function openLocal(slug: string, sha256 = slug + "-revision") {
  return store.getState().openDocument({
    slug,
    sourceKind: "local",
    rawJson: JSON.stringify({ id: slug }),
    diskSha256: sha256,
    sha256,
  });
}

describe("Auto-fight authoring document identity", () => {
  beforeEach(() => store.getState().resetStore());

  it("keeps the latest selection when local reads resolve out of order", async () => {
    let selected = "a";
    const delayed = Promise.withResolvers<LocalWorkflowCommandResponse>();
    const openingA = store.getState().openLocalDocument("a", () => selected === "a", {
      invoker: () => delayed.promise,
    });

    selected = "b";
    const openedB = await store.getState().openLocalDocument("b", () => selected === "b", {
      invoker: async () => ({
        status: "ok",
        data: { slug: "b", raw_json: '{"id":"b"}', sha256: "b-revision" },
      }),
    });
    expect(openedB?.slug).toBe("b");

    delayed.resolve({
      status: "ok",
      data: { slug: "a", raw_json: '{"id":"a"}', sha256: "a-revision" },
    });
    expect(await openingA).toBeNull();
    expect(store.getState()).toMatchObject({
      slug: "b",
      rawJson: '{"id":"b"}',
      diskSha256: "b-revision",
    });
  });

  it("rejects a save if the selected workflow is not the loaded document", async () => {
    await openLocal("a");
    const invoker = vi.fn<LocalWorkflowCommandInvoker>();
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "b", sourceKind: "local" },
      targetSlug: "b",
      apiOptions: { invoker },
    });
    expect(result.ok).toBe(false);
    expect(invoker).not.toHaveBeenCalled();
  });

  it("distinguishes an uploaded document from a local document with the same slug", async () => {
    await store.getState().openDocument({
      slug: "a",
      sourceKind: "uploaded",
      rawJson: '{"id":"upload"}',
      diskSha256: null,
      sha256: "upload-revision",
    });
    const invoker = vi.fn<LocalWorkflowCommandInvoker>();
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "a", sourceKind: "local" },
      targetSlug: "a",
      apiOptions: { invoker },
    });
    expect(result.ok).toBe(false);
    expect(invoker).not.toHaveBeenCalled();
  });

  it("sends the loaded local document and its expected revision together", async () => {
    await openLocal("b");
    const invoker = vi.fn<LocalWorkflowCommandInvoker>(async () => ({
      status: "ok",
      data: { slug: "b", sha256: "saved-b" },
    }));
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "b", sourceKind: "local" },
      targetSlug: "b",
      apiOptions: { invoker },
    });
    expect(result).toEqual({ ok: true, slug: "b", sha256: "saved-b" });
    const [command, payload] = invoker.mock.calls[0];
    expect(command).toBe("save_local_workflow");
    expect(payload).toMatchObject({
      slug: "b",
      raw_json: '{"id":"b"}',
      expected_revision: "b-revision",
    });
  });

  it("ignores a snapshot for the previous workflow even when MCP holds the lease", async () => {
    await openLocal("b");
    store.getState().toggleMcpMode(true);
    const outcome = store.getState().onExternalDiskSnapshot({
      slug: "a",
      rawJsonText: '{"id":"a"}',
      sha256: "a-later-revision",
    });
    expect(outcome).toBe("unchanged");
    expect(store.getState()).toMatchObject({
      slug: "b",
      rawJson: '{"id":"b"}',
      diskSha256: "b-revision",
    });
  });

  it("ignores a reload that finishes after the same workflow is reopened", async () => {
    await openLocal("a");
    const response = Promise.withResolvers<LocalWorkflowCommandResponse>();
    const reloading = store.getState().reloadFromDisk({
      invoker: () => response.promise,
    });
    await openLocal("a", "new-revision");
    response.resolve({
      status: "ok",
      data: { slug: "a", raw_json: '{"id":"stale-a"}', sha256: "stale" },
    });

    expect(await reloading).toBe(false);
    expect(store.getState()).toMatchObject({
      slug: "a",
      rawJson: '{"id":"a"}',
      diskSha256: "new-revision",
      busy: false,
    });
  });

  it("does not commit save metadata to a document opened while a save was in flight", async () => {
    await openLocal("a");
    const response = Promise.withResolvers<LocalWorkflowCommandResponse>();
    const saving = store.getState().saveToDisk({
      targetSlug: "a",
      apiOptions: { invoker: () => response.promise },
    });
    await openLocal("b");
    response.resolve({ status: "ok", data: { slug: "a", sha256: "saved-a" } });

    expect(await saving).toEqual({ ok: true, slug: "a", sha256: "saved-a" });
    expect(store.getState()).toMatchObject({
      slug: "b",
      rawJson: '{"id":"b"}',
      diskSha256: "b-revision",
      busy: false,
    });
  });
});
