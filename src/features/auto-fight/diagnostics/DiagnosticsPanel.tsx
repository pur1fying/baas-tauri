import { AlertCircle, AlertTriangle, CheckCircle2 } from "lucide-react";

import type { DetailResourceRef } from "@/features/auto-fight/details/detailTabsReducer";
import type {
  WorkflowDiagnostic,
  WorkflowViewModel,
} from "@/features/auto-fight/model/workflow";
import { useAppTranslation } from "@/shared/useAppTranslation";

interface DiagnosticsPanelProps {
  readonly diagnostics: readonly WorkflowDiagnostic[];
  readonly workflow: WorkflowViewModel | null;
  readonly onOpenDetail?: (resource: DetailResourceRef) => void;
}

function unescapePointerToken(token: string): string {
  return token.replaceAll("~1", "/").replaceAll("~0", "~");
}

function resolveDiagnosticTarget(
  path: string,
  workflow: WorkflowViewModel | null
): DetailResourceRef | null {
  if (!workflow || !path.startsWith("/")) return null;
  const parts = path.split("/").slice(1).map(unescapePointerToken);
  const [section, id] = parts;
  if (!id) return null;

  if (section === "states" && workflow.states[id]) {
    return { kind: "state", id, name: workflow.states[id].name };
  }
  if (section === "actions" && workflow.actions[id]) {
    return { kind: "action", id, name: workflow.actions[id].name };
  }
  if (section === "conditions" && workflow.conditions[id]) {
    return { kind: "condition", id, name: workflow.conditions[id].name };
  }
  return null;
}

export function DiagnosticsPanel({
  diagnostics,
  workflow,
  onOpenDetail,
}: DiagnosticsPanelProps) {
  const { t } = useAppTranslation();

  if (diagnostics.length === 0) {
    return (
      <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 p-6 text-center">
        <CheckCircle2 className="size-7 text-emerald-500" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">{t("autofight.diagnosticsClean")}</p>
        <p className="text-xs text-muted-foreground">{t("autofight.diagnosticsCleanHint")}</p>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto p-4">
      <div className="mx-auto max-w-4xl space-y-2.5">
        {diagnostics.map((diag, idx) => {
          const target = resolveDiagnosticTarget(diag.path, workflow);
          const isError = diag.severity === "error";
          return (
            <article
              key={`${diag.code}:${diag.path}:${idx}`}
              className={`rounded-xl border p-3 text-xs ${
                isError
                  ? "border-destructive/35 bg-destructive/5"
                  : "border-amber-500/35 bg-amber-500/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isError ? (
                    <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                  ) : (
                    <AlertTriangle
                      className="size-4 shrink-0 text-amber-500"
                      aria-hidden="true"
                    />
                  )}
                  <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                    {diag.code}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {diag.path || "/"}
                  </span>
                </div>
                {target && onOpenDetail ? (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(target)}
                    className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-sky-600 hover:bg-accent dark:text-sky-400"
                  >
                    {t("autofight.jumpToElement")}
                  </button>
                ) : null}
              </div>
              <p className="mt-1.5 text-foreground">{diag.message}</p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
