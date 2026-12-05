import { describe, expect, it } from "vitest";

import {
  getLocalWorkflow,
  listLocalWorkflows,
  LocalWorkflowRevisionConflictError,
  SAMPLE_WORKFLOW_JSON,
  saveLocalWorkflow,
} from "@/features/auto-fight";

describe("localWorkflows API client", () => {
  it("parses workflow summaries (including sidecar meta fields) and degrades gracefully when offline", async () => {
    const okResult = await listLocalWorkflows({
      baseUrl: "http://127.0.0.1:8190",
      fetcher: async () =>
        new Response(
          JSON.stringify({
            workflows: [
              {
                slug: "hovercraft_insane",
                sha256: "abc123",
                size_bytes: 2048,
                meta: {
                  name: "Hovercraft Insane P1",
                  students: ["Mika", "Himari"],
                  hub_version_id: "ver-001",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });
    expect(okResult.offline).toBe(false);
    expect(okResult.items).toHaveLength(1);
    expect(okResult.items[0]?.slug).toBe("hovercraft_insane");
    expect(okResult.items[0]?.name).toBe("Hovercraft Insane P1");
    expect(okResult.items[0]?.students).toEqual(["Mika", "Himari"]);
    expect(okResult.items[0]?.hubVersionId).toBe("ver-001");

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

  it("uses PUT /api/v1/workflows/local/{slug}, forwards expected_revision, and parses FastAPI 409 detail", async () => {
    let capturedUrl = "";
    let capturedMethod = "";
    let capturedBody = "";
    const saved = await saveLocalWorkflow(
      {
        slug: "hovercraft_insane",
        rawJsonText: SAMPLE_WORKFLOW_JSON,
        expectedRevision: "prev-sha",
        baasCppCommit: "1533f32",
        resourceIdentity: "7e8ca936",
      },
      {
        baseUrl: "http://127.0.0.1:8190",
        fetcher: async (input, init) => {
          capturedUrl = String(input);
          capturedMethod = String(init?.method ?? "");
          capturedBody = String(init?.body ?? "");
          return new Response(JSON.stringify({ sha256: "next-sha" }), { status: 200 });
        },
      }
    );
    expect(capturedUrl).toBe("http://127.0.0.1:8190/api/v1/workflows/local/hovercraft_insane");
    expect(capturedMethod).toBe("PUT");
    expect(JSON.parse(capturedBody).expected_revision).toBe("prev-sha");
    expect(JSON.parse(capturedBody).baas_cpp_commit).toBe("1533f32");
    expect(saved.sha256).toBe("next-sha");

    let caughtConflict: LocalWorkflowRevisionConflictError | null = null;
    try {
      await saveLocalWorkflow(
        {
          slug: "hovercraft_insane",
          rawJsonText: SAMPLE_WORKFLOW_JSON,
          expectedRevision: "stale-sha",
        },
        {
          baseUrl: "http://127.0.0.1:8190",
          fetcher: async () =>
            new Response(
              JSON.stringify({
                detail: {
                  code: "REVISION_CONFLICT",
                  current_revision: "disk-sha-999",
                },
              }),
              { status: 409 }
            ),
        }
      );
    } catch (err) {
      if (err instanceof LocalWorkflowRevisionConflictError) {
        caughtConflict = err;
      }
    }
    expect(caughtConflict).not.toBeNull();
    expect(caughtConflict?.currentSha256).toBe("disk-sha-999");
  });
});
