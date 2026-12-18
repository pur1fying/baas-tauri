import type { WorkflowDiagnostic } from "@/features/auto-fight/model/workflow";
import { parseWorkflow } from "@/features/auto-fight/wasm/wasmClient";
import { SERVER_VALUES } from "@/shared/serverOptions";

const CONTRACT_TARGETS = {
  CN: { server: "CN", language: "zh-cn" },
  JP: { server: "JP", language: "ja-jp" },
  Global: { server: "Global", language: "en-us" },
} as const;

const PROFILE_TARGETS = new Map<string, { server: string; language: string }>([
  [SERVER_VALUES.CN_OFFICIAL, CONTRACT_TARGETS.CN],
  [SERVER_VALUES.CN_BILIBILI, CONTRACT_TARGETS.CN],
  [SERVER_VALUES.JP, CONTRACT_TARGETS.JP],
  [SERVER_VALUES.JP_PC, CONTRACT_TARGETS.JP],
  [SERVER_VALUES.GLOBAL, CONTRACT_TARGETS.Global],
  [SERVER_VALUES.GLOBAL_TEEN, CONTRACT_TARGETS.Global],
  [SERVER_VALUES.GLOBAL_PC, CONTRACT_TARGETS.Global],
  [SERVER_VALUES.KR_ONE, { server: "Global", language: "ko-kr" }],
]);

export function resolvePreflightTarget(
  profileServer: unknown,
  workflow?: { readonly server?: string; readonly language?: string }
) {
  const profile =
    typeof profileServer === "string" ? PROFILE_TARGETS.get(profileServer) : undefined;
  if (profile && profile.server !== workflow?.server) return profile;

  const server = workflow?.server;
  if (server === "CN" || server === "JP" || server === "Global") {
    return {
      server,
      language: workflow?.language || profile?.language || CONTRACT_TARGETS[server].language,
    };
  }

  return profile ?? CONTRACT_TARGETS.CN;
}

export type WorkflowPreflightResult = {
  readonly status: "verified" | "invalid" | "unavailable" | "failed";
  readonly diagnostics: readonly WorkflowDiagnostic[];
  readonly detail?: string;
};

export async function preflightWorkflow(input: {
  readonly rawJson: string;
  readonly server: string;
  readonly language: string;
  readonly structuralDiagnostics: readonly WorkflowDiagnostic[];
}): Promise<WorkflowPreflightResult> {
  const result = await parseWorkflow(input).catch((error: unknown) => ({
    status: "error" as const,
    message: error instanceof Error ? error.message : String(error),
  }));
  if (result.status !== "ok") {
    return {
      status: result.status === "unavailable" ? "unavailable" : "failed",
      diagnostics: input.structuralDiagnostics,
      detail: result.message,
    };
  }

  return {
    status: result.data.has_errors ? "invalid" : "verified",
    diagnostics: result.data.diagnostics.map((diagnostic) => ({
      severity: diagnostic.severity.toLowerCase() === "error" ? "error" : "warning",
      code: diagnostic.code,
      ruleId: diagnostic.rule_id ?? diagnostic.code,
      path: diagnostic.path,
      message: diagnostic.message,
      relatedPaths: diagnostic.related_paths,
    })),
  };
}
