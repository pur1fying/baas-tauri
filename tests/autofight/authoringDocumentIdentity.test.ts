import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAutoFightAuthoringStore } from "@/store/useAutoFightAuthoringStore";

const store = useAutoFightAuthoringStore;
const api = { baseUrl: "http://127.0.0.1:8190" };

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
    const delayed = Promise.withResolvers<Response>();
    const openingA = store.getState().openLocalDocument("a", () => selected === "a", {
      ...api,
      fetcher: () => delayed.promise,
    });

    selected = "b";
    const openedB = await store.getState().openLocalDocument("b", () => selected === "b", {
      ...api,
      fetcher: async () =>
        new Response('{"id":"b"}', { headers: { "X-BAAS-SHA256": "b-revision" } }),
    });
    expect(openedB?.slug).toBe("b");

    delayed.resolve(new Response('{"id":"a"}', { headers: { "X-BAAS-SHA256": "a-revision" } }));
    expect(await openingA).toBeNull();
    expect(store.getState()).toMatchObject({
      slug: "b",
      rawJson: '{"id":"b"}',
      diskSha256: "b-revision",
    });
  });

  it("rejects a save if the selected workflow is not the loaded document", async () => {
    await openLocal("a");
    const fetcher = vi.fn<typeof fetch>();
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "b", sourceKind: "local" },
      targetSlug: "b",
      apiOptions: { ...api, fetcher },
    });
    expect(result.ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("distinguishes an uploaded document from a local document with the same slug", async () => {
    await store.getState().openDocument({
      slug: "a",
      sourceKind: "uploaded",
      rawJson: '{"id":"upload"}',
      diskSha256: null,
      sha256: "upload-revision",
    });
    const fetcher = vi.fn<typeof fetch>();
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "a", sourceKind: "local" },
      targetSlug: "a",
      apiOptions: { ...api, fetcher },
    });
    expect(result.ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends the loaded local document and its expected revision together", async () => {
    await openLocal("b");
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ sha256: "saved-b" }));
    const result = await store.getState().saveToDisk({
      expectedDocument: { slug: "b", sourceKind: "local" },
      targetSlug: "b",
      apiOptions: { ...api, fetcher },
    });
    expect(result).toEqual({ ok: true, slug: "b", sha256: "saved-b" });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(api.baseUrl + "/api/v1/workflows/local/b");
    expect(JSON.parse(String(init?.body))).toMatchObject({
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
    const response = Promise.withResolvers<Response>();
    const reloading = store.getState().reloadFromDisk({
      ...api,
      fetcher: () => response.promise,
    });
    await openLocal("a", "new-revision");
    response.resolve(new Response('{"id":"stale-a"}', { headers: { "X-BAAS-SHA256": "stale" } }));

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
    const response = Promise.withResolvers<Response>();
    const saving = store.getState().saveToDisk({
      targetSlug: "a",
      apiOptions: { ...api, fetcher: () => response.promise },
    });
    await openLocal("b");
    response.resolve(Response.json({ sha256: "saved-a" }));

    expect(await saving).toEqual({ ok: true, slug: "a", sha256: "saved-a" });
    expect(store.getState()).toMatchObject({
      slug: "b",
      rawJson: '{"id":"b"}',
      diskSha256: "b-revision",
      busy: false,
    });
  });
});
