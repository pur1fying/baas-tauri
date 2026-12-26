import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  computeTextSha256Hex,
  configureWasmClientForTesting,
  getContextualSchema,
  getContractInfo,
  invokeContractCAbi,
  SAMPLE_WORKFLOW_JSON,
  type BaasAfwWasmModule,
} from "@/features/auto-fight";
import {
  isAuthoringDraftDirty,
  useAutoFightAuthoringStore,
} from "@/store/useAutoFightAuthoringStore";

function createMockEmscriptenModule(
  responder: (reqJson: Record<string, unknown>) => string
): {
  module: BaasAfwWasmModule;
  liveAllocations: Set<number>;
} {
  const buffer = new ArrayBuffer(256 * 1024);
  let bumpOffset = 1024;
  const liveAllocations = new Set<number>();

  const alloc = (size: number): number => {
    const aligned = (Math.max(4, size) + 7) & ~7;
    const ptr = bumpOffset;
    bumpOffset += aligned;
    liveAllocations.add(ptr);
    return ptr;
  };

  const free = (ptr: number): void => {
    if (!liveAllocations.delete(ptr)) {
      throw new Error(`Double or invalid free at pointer ${ptr}`);
    }
  };

  const module: BaasAfwWasmModule = {
    _malloc: alloc,
    _free: free,
    _baas_afw_free: free,
    _baas_afw_invoke(reqPtr, reqLen, outLenPtr) {
      const heapU8 = new Uint8Array(buffer);
      const heapU32 = new Uint32Array(buffer);
      const reqText = new TextDecoder().decode(heapU8.slice(reqPtr, reqPtr + reqLen));
      const reqObj = JSON.parse(reqText) as Record<string, unknown>;
      const respText = responder(reqObj);
      const respBytes = new TextEncoder().encode(respText);
      const resPtr = alloc(respBytes.byteLength);
      heapU8.set(respBytes, resPtr);
      heapU32[outLenPtr >>> 2] = respBytes.byteLength;
      return resPtr;
    },
    get HEAPU8() {
      return new Uint8Array(buffer);
    },
    get HEAPU32() {
      return new Uint32Array(buffer);
    },
  };

  return { module, liveAllocations };
}

describe("Contract C WASM client and single-writer authoring store", () => {
  beforeEach(() => {
    configureWasmClientForTesting(null);
    useAutoFightAuthoringStore.getState().resetStore();
  });

  afterEach(() => {
    configureWasmClientForTesting(null);
    useAutoFightAuthoringStore.getState().resetStore();
  });

  it("round-trips UTF-8 JSON across invokeContractCAbi and frees all buffers even on parse failure", () => {
    const { module, liveAllocations } = createMockEmscriptenModule((req) => {
      if (req.op === "corrupt") {
        return "{invalid-json";
      }
      return JSON.stringify({
        ok: true,
        baas_cpp_commit: "1533f32",
        resource_identity: "7e8ca936",
        echo_op: req.op,
      });
    });

    const okResult = invokeContractCAbi(module, { op: "get_contract_info" }) as Record<
      string,
      unknown
    >;
    expect(okResult.baas_cpp_commit).toBe("1533f32");
    expect(liveAllocations.size).toBe(0);

    expect(() => invokeContractCAbi(module, { op: "corrupt" })).toThrow();
    expect(liveAllocations.size).toBe(0);
  });

  it("degrades cleanly with WASM_UNAVAILABLE when baas_afw.wasm is not installed", async () => {
    configureWasmClientForTesting("unavailable");
    const res = await getContractInfo();
    expect(res.status).toBe("unavailable");
    if (res.status === "unavailable") {
      expect(res.code).toBe("WASM_UNAVAILABLE");
    }
  });

  it("parses SchemaService.cpp JSON Schema 2020-12 contextual payloads and C++ nested error envelopes", async () => {
    const { module, liveAllocations } = createMockEmscriptenModule((req) => {
      if (req.op === "get_contextual_schema") {
        expect(req.target).toBe("action_step");
        return JSON.stringify({
          ok: true,
          resource_identity: "7e8ca936",
          schema: {
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            required: ["t", "op"],
            properties: {
              t: { const: "skill" },
              op: { type: "string", enum: ["click", "drag"] },
              skill_n: { type: "string", enum: ["Mika", "Himari"] },
              l_rel_idx: { type: "integer", minimum: 0, maximum: 2 },
            },
          },
        });
      }
      return JSON.stringify({
        ok: false,
        error: { code: "UNKNOWN_OPERATION", message: "Unsupported operation" },
      });
    });

    configureWasmClientForTesting(module);
    const schemaRes = await getContextualSchema({
      rawJson: SAMPLE_WORKFLOW_JSON,
      target: { kind: "action", id: "burst_combo" },
      partialInput: { t: "skill" },
    });
    expect(schemaRes.status).toBe("ok");
    if (schemaRes.status === "ok") {
      expect(schemaRes.data.skill_names).toEqual(["Mika", "Himari"]);
      expect(schemaRes.data.fields.map((f) => f.name)).toEqual([
        "op",
        "skill_n",
        "l_rel_idx",
      ]);
    }
    expect(liveAllocations.size).toBe(0);
  });

  it("enforces writerLease, undo/redo only on applied===true, and 409 conflict detection", async () => {
    const { module, liveAllocations } = createMockEmscriptenModule((req) => {
      if (req.op === "get_contract_info") {
        return JSON.stringify({
          ok: true,
          protocol_version: 1,
          baas_cpp_commit: "1533f32",
          resource_identity: "7e8ca936",
        });
      }
      if (req.op === "apply_operations") {
        const ops = req.operations as Array<Record<string, unknown>>;
        const firstOp = ops[0];
        if (firstOp?.op === "delete_state" && firstOp.name === "opening") {
          return JSON.stringify({
            ok: true,
            applied: false,
            has_errors: true,
            errors: [
              {
                severity: "error",
                code: "REFERENCED_ELEMENT_DELETE",
                path: "/states/opening",
                message: "Cannot delete start_state",
              },
            ],
            warnings: [],
            domain_diff: [],
          });
        }
        if (firstOp?.op === "set_start_state") {
          const parsed = JSON.parse(String(req.raw_json)) as Record<string, unknown>;
          parsed.start_state = firstOp.state_name;
          return JSON.stringify({
            ok: true,
            applied: true,
            has_errors: false,
            raw_json: JSON.stringify(parsed, null, 2),
            errors: [],
            warnings: [],
            domain_diff: [
              {
                element_kind: "workflow",
                element_id: "root",
                change_kind: "modified",
                field: "start_state",
                before_digest: "opening",
                after_digest: String(firstOp.state_name),
              },
            ],
          });
        }
      }
      if (req.op === "diff_workflow") {
        return JSON.stringify({
          ok: true,
          has_errors: false,
          errors: [],
          domain_diff: [
            {
              element_kind: "workflow",
              element_id: "root",
              change_kind: "modified",
              field: "start_state",
            },
          ],
        });
      }
      return JSON.stringify({ ok: true });
    });

    configureWasmClientForTesting(module);
    const store = useAutoFightAuthoringStore.getState();
    await store.probeContractInfo();
    expect(useAutoFightAuthoringStore.getState().wasmStatus).toBe("ready");

    const initialSha = await computeTextSha256Hex(SAMPLE_WORKFLOW_JSON);
    await store.openDocument({
      slug: "hovercraft_insane",
      sourceKind: "local",
      rawJson: SAMPLE_WORKFLOW_JSON,
      diskSha256: initialSha,
      sha256: initialSha,
    });

    // 1. Rejected operation MUST NOT push to undoStack or mutate rawJson.
    const rejected = await useAutoFightAuthoringStore
      .getState()
      .applyOperations([{ op: "delete_state", name: "opening" }]);
    expect(rejected.applied).toBe(false);
    expect(useAutoFightAuthoringStore.getState().undoStack).toHaveLength(0);
    expect(useAutoFightAuthoringStore.getState().draftSha256).toBe(initialSha);

    // 2. Valid operation pushes prior snapshot to undoStack and marks draft dirty.
    const applied = await useAutoFightAuthoringStore
      .getState()
      .applyOperations([{ op: "set_start_state", state_name: "burst_cycle" }]);
    expect(applied.applied).toBe(true);
    expect(useAutoFightAuthoringStore.getState().undoStack).toHaveLength(1);
    expect(isAuthoringDraftDirty(useAutoFightAuthoringStore.getState())).toBe(true);
    expect(JSON.parse(useAutoFightAuthoringStore.getState().rawJson).start_state).toBe(
      "burst_cycle"
    );

    // 3. Switching to MCP mode while dirty MUST block and prompt save/discard.
    const blockedMcp = useAutoFightAuthoringStore.getState().toggleMcpMode(true);
    expect(blockedMcp.ok).toBe(false);
    expect(useAutoFightAuthoringStore.getState().writerLease).toBe("ui");
    expect(useAutoFightAuthoringStore.getState().dirtyMcpPrompt).toBe(true);

    // 4. Undo restores baseline sha256; Redo re-applies.
    expect(useAutoFightAuthoringStore.getState().undo()).toBe(true);
    expect(useAutoFightAuthoringStore.getState().draftSha256).toBe(initialSha);
    expect(useAutoFightAuthoringStore.getState().redo()).toBe(true);
    expect(JSON.parse(useAutoFightAuthoringStore.getState().rawJson).start_state).toBe(
      "burst_cycle"
    );

    // 5. Save conflict (REVISION_CONFLICT) populates conflictState and supports diff comparison.
    const conflictSave = await useAutoFightAuthoringStore.getState().saveToDisk({
      apiOptions: {
        invoker: async () => ({
          status: "error",
          code: "REVISION_CONFLICT",
          error: "Workflow file on disk does not match expected_revision",
          data: { current_revision: "external-mcp-sha", current_sha256: "external-mcp-sha" },
        }),
      },
    });
    expect(conflictSave.ok).toBe(false);
    if (!conflictSave.ok) {
      expect(conflictSave.conflict).toBe(true);
    }
    expect(useAutoFightAuthoringStore.getState().conflictState?.currentDiskSha256).toBe(
      "external-mcp-sha"
    );

    await useAutoFightAuthoringStore.getState().compareConflictWithDisk({
      invoker: async () => ({
        status: "ok",
        data: {
          slug: "hovercraft_insane",
          raw_json: SAMPLE_WORKFLOW_JSON,
          sha256: "external-mcp-sha",
        },
      }),
    });
    expect(useAutoFightAuthoringStore.getState().conflictState?.diff).toHaveLength(1);

    // 6. Discard back to clean baseline, enable MCP lease, and verify UI edits are rejected.
    useAutoFightAuthoringStore.getState().discardDraftChanges();
    useAutoFightAuthoringStore.getState().dismissConflict();
    const enabledMcp = useAutoFightAuthoringStore.getState().toggleMcpMode(true);
    expect(enabledMcp.ok).toBe(true);
    expect(useAutoFightAuthoringStore.getState().writerLease).toBe("mcp");

    const mcpRejected = await useAutoFightAuthoringStore
      .getState()
      .applyOperations([{ op: "set_start_state", state_name: "wait_cost" }]);
    expect(mcpRejected.applied).toBe(false);
    if (!mcpRejected.applied) {
      expect(mcpRejected.reason).toBe("MCP_LEASE_ACTIVE");
    }

    // 7. External disk update during MCP lease hot-reloads cleanly.
    const mcpUpdatedJson = JSON.stringify(
      { ...JSON.parse(SAMPLE_WORKFLOW_JSON), start_state: "wait_cost" },
      null,
      2
    );
    const mcpSha = await computeTextSha256Hex(mcpUpdatedJson);
    const watchStatus = useAutoFightAuthoringStore.getState().onExternalDiskSnapshot({
      slug: "hovercraft_insane",
      rawJsonText: mcpUpdatedJson,
      sha256: mcpSha,
    });
    expect(watchStatus).toBe("reloaded");
    expect(JSON.parse(useAutoFightAuthoringStore.getState().rawJson).start_state).toBe(
      "wait_cost"
    );
    expect(liveAllocations.size).toBe(0);
  });
});
