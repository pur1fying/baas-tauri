import { afterEach, describe, expect, it } from "vitest";

import {
  computeTextSha256Hex,
  configureWasmClientForTesting,
  downloadAndImportHubVersion,
  HubIntegrityMismatchError,
  HubPublishValidationError,
  publishWorkflowToHub,
  SAMPLE_WORKFLOW_JSON,
  searchHubVersions,
} from "@/features/auto-fight";

describe("GO_BAAS Hub client (OpenAPI v1)", () => {
  afterEach(() => {
    configureWasmClientForTesting(null);
  });

  it("serializes unauthenticated /api/v1/hub/search query filters including comma-joined students", async () => {
    let requestedUrl = "";
    const res = await searchHubVersions(
      {
        server: "JP",
        language: "ja-jp",
        game_mode: "total_assault",
        boss_code: "hovercraft",
        difficulty: "LUNATIC",
        battle_type: "normal",
        students: ["Mika", " Himari ", ""],
        q: "p1",
        limit: 10,
      },
      {
        hubBaseUrl: "https://hub.example.test",
        fetcher: async (input) => {
          requestedUrl = String(input);
          return new Response(
            JSON.stringify({ items: [], total: 0, limit: 10, offset: 0 }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        },
      }
    );

    const parsedUrl = new URL(requestedUrl);
    expect(parsedUrl.pathname).toBe("/api/v1/hub/search");
    expect(parsedUrl.searchParams.get("server")).toBe("JP");
    expect(parsedUrl.searchParams.get("difficulty")).toBe("LUNATIC");
    expect(parsedUrl.searchParams.get("students")).toBe("Mika,Himari");
    expect(res.total).toBe(0);
  });

  it("verifies WebCrypto SHA-256 against X-BAAS-SHA256, rejects tampered payloads, and flags resource_identity mismatch", async () => {
    configureWasmClientForTesting("unavailable");

    const losslessAxis = `${JSON.stringify(
      {
        ...JSON.parse(SAMPLE_WORKFLOW_JSON),
        video_link: "https://www.youtube.com/watch?v=baas",
      },
      null,
      2
    )}\n`;
    const validSha = await computeTextSha256Hex(losslessAxis);

    let localPutCount = 0;
    let savedPayload: Record<string, unknown> = {};

    // 1. Tampered payload MUST be rejected before touching local disk API.
    await expect(
      downloadAndImportHubVersion(
        {
          versionId: "ver-tampered",
          targetSlug: "tampered_axis",
          expectedSha256: validSha,
          localApiOptions: {
            baseUrl: "http://127.0.0.1:8190",
            fetcher: async () => {
              localPutCount += 1;
              return new Response(JSON.stringify({ sha256: validSha }), { status: 200 });
            },
          },
        },
        {
          hubBaseUrl: "https://hub.example.test",
          fetcher: async () =>
            new Response(`${losslessAxis} /* tampered */`, {
              status: 200,
              headers: { "X-BAAS-SHA256": validSha },
            }),
        }
      )
    ).rejects.toBeInstanceOf(HubIntegrityMismatchError);
    expect(localPutCount).toBe(0);

    // 2. Authentic payload passes SHA-256 check, detects resource_identity mismatch non-blockingly, and saves verbatim.
    const imported = await downloadAndImportHubVersion(
      {
        versionId: "ver-clean-01",
        targetSlug: "hovercraft_lunatic_v1",
        name: "Hovercraft Lunatic",
        expectedSha256: validSha,
        localContractInfo: {
          baas_cpp_commit: "1533f32",
          resource_identity: "local-older-resource-sha",
        },
        localApiOptions: {
          baseUrl: "http://127.0.0.1:8190",
          fetcher: async (_url, init) => {
            localPutCount += 1;
            savedPayload = JSON.parse(String(init?.body ?? "{}")) as Record<
              string,
              unknown
            >;
            return new Response(JSON.stringify({ sha256: validSha }), { status: 200 });
          },
        },
      },
      {
        hubBaseUrl: "https://hub.example.test",
        fetcher: async () =>
          new Response(losslessAxis, {
            status: 200,
            headers: {
              "X-BAAS-SHA256": validSha,
              "X-BAAS-Contract-Commit": "1533f32e3279",
              "X-BAAS-Resource-Identity": "remote-newer-resource-sha",
              "X-BAAS-Server": "CN",
              "X-BAAS-Language": "zh-cn",
            },
          }),
      }
    );

    expect(localPutCount).toBe(1);
    expect(savedPayload.raw_json).toBe(losslessAxis);
    expect(savedPayload.hub_version_id).toBe("ver-clean-01");
    expect(imported.resourceIdentityMismatch).toBe(true);
    expect(imported.remoteResourceIdentity).toBe("remote-newer-resource-sha");
  });

  it("executes authenticated PAT publish pipeline and surfaces 422 C++ validation_report errors", async () => {
    const calls: Array<{ method: string; url: string; auth: string | null }> = [];

    const okPublish = await publishWorkflowToHub(
      {
        pat: "baas_pat_secret_token",
        rawJsonText: SAMPLE_WORKFLOW_JSON,
        projectName: "Hovercraft Insane",
        projectSlug: "hovercraft-insane",
        versionLabel: "v1.0.0",
        taxonomy: {
          server: "CN",
          language: "zh-cn",
          game_mode: "total_assault",
          boss_code: "hovercraft",
          difficulty: "INSANE",
          terrain: "outdoor",
        },
      },
      {
        hubBaseUrl: "https://hub.example.test",
        fetcher: async (input, init) => {
          const url = String(input);
          const method = String(init?.method ?? "GET");
          const headers = new Headers(init?.headers);
          calls.push({ method, url, auth: headers.get("Authorization") });

          if (url.endsWith("/api/v1/projects") && method === "POST") {
            return new Response(
              JSON.stringify({
                id: "proj-uuid-1",
                owner_type: "user",
                owner_id: 1,
                owner_username: "sensei",
                slug: "hovercraft-insane",
                name: "Hovercraft Insane",
                visibility: "public",
                current_revision: 0,
              }),
              { status: 201 }
            );
          }
          if (url.endsWith("/api/v1/projects/proj-uuid-1/draft") && method === "PUT") {
            expect(headers.get("Content-Type")).toBe("application/vnd.baas.axis+json");
            return new Response(
              JSON.stringify({
                project_id: "proj-uuid-1",
                revision_number: 1,
                axis_sha256: "abc",
                byte_length: SAMPLE_WORKFLOW_JSON.length,
              }),
              { status: 201 }
            );
          }
          return new Response(
            JSON.stringify({
              id: "ver-uuid-1",
              project_id: "proj-uuid-1",
              source_revision: 1,
              version_label: "v1.0.0",
              release_notes: "",
              axis_sha256: "abc",
              byte_length: SAMPLE_WORKFLOW_JSON.length,
              baas_cpp_commit: "1533f32",
              resource_identity: "7e8ca936",
              warning_count: 0,
              taxonomy: {
                server: "CN",
                language: "zh-cn",
                game_mode: "total_assault",
                boss_code: "hovercraft",
                difficulty: "INSANE",
              },
              battle_type: "normal",
              yolo_model: "best.onnx",
              state_count: 6,
              students: ["Mika"],
              published_at: "2026-12-05T10:00:00Z",
            }),
            { status: 201 }
          );
        },
      }
    );

    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.auth === "Bearer baas_pat_secret_token")).toBe(true);
    expect(okPublish.publishedVersion.version_label).toBe("v1.0.0");

    // Verify 422 WORKFLOW_VALIDATION_FAILED surfaces BAAS_Cpp CheckReport diagnostics.
    let caught422: HubPublishValidationError | null = null;
    try {
      await publishWorkflowToHub(
        {
          pat: "baas_pat_secret_token",
          projectId: "proj-uuid-1",
          rawJsonText: SAMPLE_WORKFLOW_JSON,
          projectName: "Broken Workflow",
          versionLabel: "v1.0.1",
          taxonomy: {
            server: "CN",
            language: "zh-cn",
            game_mode: "total_assault",
            boss_code: "hovercraft",
            difficulty: "INSANE",
          },
        },
        {
          hubBaseUrl: "https://hub.example.test",
          fetcher: async (input) => {
            const url = String(input);
            if (url.endsWith("/draft")) {
              return new Response(
                JSON.stringify({
                  project_id: "proj-uuid-1",
                  revision_number: 2,
                  axis_sha256: "def",
                  byte_length: 100,
                }),
                { status: 201 }
              );
            }
            return new Response(
              JSON.stringify({
                status: 422,
                code: "WORKFLOW_VALIDATION_FAILED",
                detail: "C++ workflow checker found 1 error",
                validation_report: {
                  baas_cpp_commit: "1533f32",
                  resource_identity: "7e8ca936",
                  has_errors: true,
                  errors: [
                    {
                      severity: "error",
                      code: "FIELD_REQUIRED",
                      path: "/actions",
                      message: "Missing required object field actions",
                    },
                  ],
                },
              }),
              { status: 422, headers: { "Content-Type": "application/problem+json" } }
            );
          },
        }
      );
    } catch (err) {
      if (err instanceof HubPublishValidationError) {
        caught422 = err;
      }
    }

    expect(caught422).not.toBeNull();
    expect(caught422?.code).toBe("WORKFLOW_VALIDATION_FAILED");
    expect(caught422?.validationReport?.errors[0]?.code).toBe("FIELD_REQUIRED");
  });
});
