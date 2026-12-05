import { describe, expect, it } from "vitest";

import {
  getLocalWorkflow,
  listLocalWorkflows,
  LocalWorkflowRevisionConflictError,
  SAMPLE_WORKFLOW_JSON,
  saveLocalWorkflow,
} from "@/features/auto-fight";

describe("localWorkflows API client", () => {
  it("parses workflow summaries from /api/v1/workflows/local and degrades gracefully when offline", async () => {
    const okResult = await listLocalWorkflows({
      baseUrl: "http://127.0.0.1:8190",
      fetcher: async () =>
        new Response(
          JSON.stringify({
            workflows: [
              {
                slug: "hovercraft_insane",
                name: "Hovercraft Insane P1",
                filename: "hovercraft_insane.json",
                sha256: "abc123",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });
    expect(okResult.offline).toBe(false);
    expect(okResult.items).toHaveLength(1);
    expect(okResult.items[0]?.slug).toBe("hovercraft_insane");

    const offlineResult = await listLocalWorkflows({
      baseUrl: "http://127.0.0.1:8190",
      fetcher: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    expect(offlineResult.offline).toBe(true);
    expect(offlineResult.items).toEqual([]);
  });

  it("preserves lossless raw axis JSON bytes on getLocalWorkflow", async () => {
    const rawWithExtensions = JSON.stringify(
      {
        ...JSON.parse(SAMPLE_WORKFLOW_JSON),
        video_link: "https://www.bilibili.com/video/BV1test",
        custom_extension_note: "must-survive-verbatim",
      },
      null,
      2
    );

    const doc = await getLocalWorkflow("hovercraft_insane", {
      baseUrl: "http://127.0.0.1:8190",
      fetcher: async () =>
        new Response(rawWithExtensions, {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-BAAS-SHA256": "deadbeef01",
          },
        }),
    });

    expect(doc.rawJsonText).toBe(rawWithExtensions);
    expect(doc.sha256).toBe("deadbeef01");
  });

  it("forwards expected_revision and surfaces 409 optimistic lock conflicts", async () => {
    let capturedBody = "";
    const saved = await saveLocalWorkflow(
      {
        slug: "hovercraft_insane",
        rawJsonText: SAMPLE_WORKFLOW_JSON,
        expectedRevision: "prev-sha",
      },
      {
        baseUrl: "http://127.0.0.1:8190",
        fetcher: async (_input, init) => {
          capturedBody = String(init?.body ?? "");
          return new Response(JSON.stringify({ sha256: "next-sha" }), { status: 200 });
        },
      }
    );
    expect(JSON.parse(capturedBody).expected_revision).toBe("prev-sha");
    expect(saved.sha256).toBe("next-sha");

    await expect(
      saveLocalWorkflow(
        {
          slug: "hovercraft_insane",
          rawJsonText: SAMPLE_WORKFLOW_JSON,
          expectedRevision: "stale-sha",
        },
        {
          baseUrl: "http://127.0.0.1:8190",
          fetcher: async () =>
            new Response(JSON.stringify({ current_sha256: "disk-sha" }), { status: 409 }),
        }
      )
    ).rejects.toBeInstanceOf(LocalWorkflowRevisionConflictError);
  });
});
