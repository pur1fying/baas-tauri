import { afterEach, expect, it, vi } from "vitest";

import {
  preflightWorkflow,
  resolvePreflightTarget,
} from "@/features/auto-fight/diagnostics/workflowPreflight";
import { configureWasmClientForTesting } from "@/features/auto-fight/wasm/wasmClient";
import { SERVER_VALUES } from "@/shared/serverOptions";

const input = {
  rawJson: '{"states":{}}',
  server: "JP",
  language: "ja-jp",
  structuralDiagnostics: [
    {
      severity: "warning",
      code: "WORKFLOW_START_STATE_MISSING",
      ruleId: "workflow.start_state",
      path: "/start_state",
      message: "No start state",
    } as const,
  ],
};

afterEach(() => configureWasmClientForTesting(null));

it("validates the exact draft for the selected server and language, without editing it", async () => {
  const invoke = vi.fn(async () => ({
    status: "ok" as const,
    data: { ok: true, has_errors: false, errors: [], warnings: [] },
  }));
  configureWasmClientForTesting({ invoke });

  expect(await preflightWorkflow(input)).toEqual({ status: "verified", diagnostics: [] });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("parse_workflow", {
    raw_json: input.rawJson,
    server: "JP",
    language: "ja-jp",
  });
});

it("uses authoritative diagnostics and keeps the paths for the diagnostics panel", async () => {
  configureWasmClientForTesting({
    invoke: async () => ({
      status: "ok",
      data: {
        ok: true,
        has_errors: true,
        errors: [],
        warnings: [],
        diagnostics: [
          {
            severity: "error",
            code: "BAAS_INVALID_REFERENCE",
            rule_id: "axis.invalid_reference",
            path: "/states/example/action",
            message: "Invalid action",
            related_paths: ["/actions"],
          },
        ],
      },
    }),
  });

  expect(await preflightWorkflow(input)).toEqual({
    status: "invalid",
    diagnostics: [
      {
        severity: "error",
        code: "BAAS_INVALID_REFERENCE",
        ruleId: "axis.invalid_reference",
        path: "/states/example/action",
        message: "Invalid action",
        relatedPaths: ["/actions"],
      },
    ],
  });
});

it("keeps structural diagnostics but never reports a pass when the engine is unavailable", async () => {
  configureWasmClientForTesting("unavailable");
  expect(await preflightWorkflow(input)).toMatchObject({
    status: "unavailable",
    diagnostics: input.structuralDiagnostics,
  });
});

it("distinguishes a worker failure from both invalid JSON and an unavailable engine", async () => {
  configureWasmClientForTesting({
    invoke: async () => {
      throw new Error("Worker failed");
    },
  });
  expect(await preflightWorkflow(input)).toEqual({
    status: "failed",
    diagnostics: input.structuralDiagnostics,
    detail: "Worker failed",
  });
});

it("uses the profile server, matching workflow language, or the contract default", () => {
  expect(resolvePreflightTarget(SERVER_VALUES.JP_PC, { server: "CN", language: "zh-cn" })).toEqual({
    server: "JP",
    language: "ja-jp",
  });
  expect(
    resolvePreflightTarget(SERVER_VALUES.GLOBAL, { server: "Global", language: "zh-tw" })
  ).toEqual({
    server: "Global",
    language: "zh-tw",
  });
  expect(resolvePreflightTarget(undefined)).toEqual({ server: "CN", language: "zh-cn" });
});
