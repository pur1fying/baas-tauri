import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Code2,
  GitBranch,
  Link2,
  ListTree,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import type { DetailResourceRef } from "@/features/auto-fight/details/detailTabsReducer";
import type {
  ActionViewModel,
  ConditionViewModel,
  StateViewModel,
  WorkflowViewModel,
} from "@/features/auto-fight/model/workflow";
import { getContextualSchema } from "@/features/auto-fight/wasm/wasmClient";
import type {
  ContextualFieldDescriptor,
  ContextualSchemaResult,
  TypedDomainOperation,
} from "@/features/auto-fight/wasm/wasmTypes";
import { useAppTranslation } from "@/shared/useAppTranslation";
import { useAutoFightAuthoringStore } from "@/store/useAutoFightAuthoringStore";

interface DetailContentProps {
  readonly workflow: WorkflowViewModel;
  readonly resource: DetailResourceRef;
  readonly onOpenDetail: (resource: DetailResourceRef) => void;
}

type SubView = "fields" | "edit" | "json" | "usage";

export function getDetailAnchorDomId(anchorId: string): string {
  return `auto-fight-detail-${anchorId}`;
}

function getResourceRawValue(workflow: WorkflowViewModel, resource: DetailResourceRef): unknown {
  switch (resource.kind) {
    case "workflow":
      return workflow.sourceJson;
    case "state":
      return workflow.states[resource.id]?.raw;
    case "action":
      return workflow.actions[resource.id]?.raw;
    case "condition":
      return workflow.conditions[resource.id]?.raw;
  }
}

function resourceExists(workflow: WorkflowViewModel, resource: DetailResourceRef): boolean {
  if (resource.kind === "workflow") return resource.id === workflow.id;
  if (resource.kind === "state") return workflow.states[resource.id] !== undefined;
  if (resource.kind === "action") return workflow.actions[resource.id] !== undefined;
  return workflow.conditions[resource.id] !== undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface UsageEntry {
  readonly key: string;
  readonly stateId: string;
  readonly stateName: string;
  readonly anchorId?: string;
  readonly slotKind: "action" | "condition" | "default" | "action-fail";
  readonly index?: number;
}

function getUsageEntries(
  workflow: WorkflowViewModel,
  resource: DetailResourceRef
): readonly UsageEntry[] {
  if (resource.kind === "workflow") return [];
  if (resource.kind === "action") {
    return Object.values(workflow.states)
      .filter((state) => state.actionId === resource.id)
      .map((state) => ({
        key: `${state.id}:action`,
        stateId: state.id,
        stateName: state.name,
        slotKind: "action" as const,
      }));
  }
  if (resource.kind === "condition") {
    return Object.values(workflow.states).flatMap((state) =>
      state.transitions.flatMap((transition, index) =>
        transition.conditionId === resource.id
          ? [
              {
                key: `${state.id}:condition:${index}`,
                stateId: state.id,
                stateName: state.name,
                anchorId: `${state.id}:condition:${index}`,
                slotKind: "condition" as const,
                index: index + 1,
              },
            ]
          : []
      )
    );
  }

  return Object.values(workflow.states).flatMap((state) => {
    const entries: UsageEntry[] = [];
    state.transitions.forEach((transition, index) => {
      if (transition.nextStateId === resource.id) {
        entries.push({
          key: `${state.id}:condition:${index}`,
          stateId: state.id,
          stateName: state.name,
          anchorId: `${state.id}:condition:${index}`,
          slotKind: "condition",
          index: index + 1,
        });
      }
    });
    if (state.defaultTransition === resource.id) {
      entries.push({
        key: `${state.id}:default:0`,
        stateId: state.id,
        stateName: state.name,
        anchorId: `${state.id}:default:0`,
        slotKind: "default",
      });
    }
    if (state.actionFailTransition === resource.id) {
      entries.push({
        key: `${state.id}:action-fail:0`,
        stateId: state.id,
        stateName: state.name,
        anchorId: `${state.id}:action-fail:0`,
        slotKind: "action-fail",
      });
    }
    return entries;
  });
}

function DetailField({
  heading,
  anchorId,
  isLocated,
  children,
}: {
  heading: string;
  anchorId?: string;
  isLocated?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      id={anchorId === undefined ? undefined : getDetailAnchorDomId(anchorId)}
      className={`rounded-lg border p-2.5 text-xs transition-colors ${
        isLocated
          ? "border-sky-500/60 bg-sky-500/10"
          : "border-border bg-surface-secondary/50"
      }`}
    >
      <div className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {heading}
      </div>
      <div className="min-w-0 break-words text-foreground">{children}</div>
    </div>
  );
}

function WorkflowFieldsView({
  workflow,
  onOpenDetail,
}: {
  workflow: WorkflowViewModel;
  onOpenDetail: (resource: DetailResourceRef) => void;
}) {
  const { t } = useAppTranslation();
  const startState = workflow.states[workflow.startStateId];
  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold">{workflow.name}</h3>
        {workflow.summary ? (
          <p className="mt-1 text-xs text-muted-foreground">{workflow.summary}</p>
        ) : null}
      </div>
      <DetailField heading={t("autofight.fieldBattleType")}>
        <code className="font-mono text-xs">{workflow.battleType}</code>
      </DetailField>
      <DetailField heading={t("autofight.fieldStartState")}>
        {startState ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-sky-600 hover:underline dark:text-sky-400"
            onClick={() =>
              onOpenDetail({ kind: "state", id: startState.id, name: startState.name })
            }
          >
            <GitBranch className="size-3.5" aria-hidden="true" />
            <span>{startState.name}</span>
          </button>
        ) : (
          <span className="text-muted-foreground">{workflow.startStateId || "—"}</span>
        )}
      </DetailField>
      {workflow.formation ? (
        <DetailField heading={t("autofight.fieldFormation")}>
          <div className="space-y-1">
            <div>
              <span className="text-muted-foreground">{t("autofight.formationFront")}: </span>
              <span>{workflow.formation.front.join(", ") || "—"}</span>
            </div>
            {workflow.formation.back.length > 0 ? (
              <div>
                <span className="text-muted-foreground">{t("autofight.formationBack")}: </span>
                <span>{workflow.formation.back.join(", ")}</span>
              </div>
            ) : null}
            <div>
              <span className="text-muted-foreground">{t("autofight.formationSkills")}: </span>
              <span>{workflow.formation.allAppearedSkills.join(", ") || "—"}</span>
            </div>
          </div>
        </DetailField>
      ) : null}
      {workflow.yoloSetting ? (
        <DetailField heading={t("autofight.fieldYolo")}>
          <code className="font-mono text-xs">
            {workflow.yoloSetting.model} · {workflow.yoloSetting.nmsType} ·{" "}
            {t("autofight.timeoutMs", { ms: workflow.yoloSetting.updateInterval })}
          </code>
        </DetailField>
      ) : null}
    </div>
  );
}

function StateFieldsView({
  state,
  workflow,
  anchorId,
  onOpenDetail,
}: {
  state: StateViewModel;
  workflow: WorkflowViewModel;
  anchorId?: string;
  onOpenDetail: (resource: DetailResourceRef) => void;
}) {
  const { t } = useAppTranslation();
  const action = state.actionId ? workflow.actions[state.actionId] : undefined;
  const actionFailAnchor = `${state.id}:action-fail:0`;
  const defaultAnchor = `${state.id}:default:0`;

  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold">{state.name}</h3>
        {state.summary ? (
          <p className="mt-1 text-xs text-muted-foreground">{state.summary}</p>
        ) : null}
      </div>
      <DetailField heading={t("autofight.fieldResourceId")}>
        <code className="font-mono text-xs">{state.id}</code>
      </DetailField>
      <DetailField heading={t("autofight.actionLabel")}>
        {state.actionId === undefined ? (
          <span className="text-muted-foreground">{t("autofight.noAction")}</span>
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-sky-600 hover:underline dark:text-sky-400"
            onClick={() =>
              onOpenDetail({
                kind: "action",
                id: state.actionId!,
                name: action?.name ?? state.actionId!,
              })
            }
          >
            <Zap className="size-3.5" aria-hidden="true" />
            <span>{action?.name ?? state.actionId}</span>
          </button>
        )}
      </DetailField>
      <DetailField
        heading={t("autofight.transferActionFail")}
        anchorId={actionFailAnchor}
        isLocated={anchorId === actionFailAnchor}
      >
        {state.actionFailTransition === undefined ? (
          <span className="text-muted-foreground">{t("autofight.noneValue")}</span>
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"
            onClick={() =>
              onOpenDetail({
                kind: "state",
                id: state.actionFailTransition!,
                name:
                  workflow.states[state.actionFailTransition!]?.name ??
                  state.actionFailTransition!,
              })
            }
          >
            <ArrowRight className="size-3.5" aria-hidden="true" />
            <span>
              {workflow.states[state.actionFailTransition]?.name ?? state.actionFailTransition}
            </span>
          </button>
        )}
      </DetailField>
      <DetailField heading={t("autofight.fieldOrderedConditions")}>
        {state.transitions.length === 0 ? (
          <span className="text-muted-foreground">{t("autofight.noneValue")}</span>
        ) : (
          <div className="space-y-1.5">
            {state.transitions.map((tr, index) => {
              const condAnchor = `${state.id}:condition:${index}`;
              const condName = workflow.conditions[tr.conditionId]?.name ?? tr.conditionId;
              const nextName = workflow.states[tr.nextStateId]?.name ?? tr.nextStateId;
              return (
                <div
                  id={getDetailAnchorDomId(condAnchor)}
                  key={`${tr.conditionId}:${index}`}
                  className={`flex flex-wrap items-center gap-1.5 rounded px-1.5 py-1 ${
                    anchorId === condAnchor ? "bg-sky-500/15" : "bg-background/60"
                  }`}
                >
                  <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                    {index + 1}
                  </span>
                  <button
                    type="button"
                    className="font-medium text-sky-600 hover:underline dark:text-sky-400"
                    onClick={() =>
                      onOpenDetail({ kind: "condition", id: tr.conditionId, name: condName })
                    }
                  >
                    {condName}
                  </button>
                  <span className="text-muted-foreground">→</span>
                  <button
                    type="button"
                    className="font-medium hover:underline"
                    onClick={() =>
                      onOpenDetail({ kind: "state", id: tr.nextStateId, name: nextName })
                    }
                  >
                    {nextName}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </DetailField>
      <DetailField
        heading={t("autofight.transferDefault")}
        anchorId={defaultAnchor}
        isLocated={anchorId === defaultAnchor}
      >
        {state.defaultTransition === undefined ? (
          <span className="text-muted-foreground">{t("autofight.noneValue")}</span>
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium hover:underline"
            onClick={() =>
              onOpenDetail({
                kind: "state",
                id: state.defaultTransition!,
                name:
                  workflow.states[state.defaultTransition!]?.name ?? state.defaultTransition!,
              })
            }
          >
            <ArrowRight className="size-3.5" aria-hidden="true" />
            <span>
              {workflow.states[state.defaultTransition]?.name ?? state.defaultTransition}
            </span>
          </button>
        )}
      </DetailField>
    </div>
  );
}

function ActionFieldsView({ action }: { action: ActionViewModel }) {
  const { t } = useAppTranslation();
  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold">{action.name}</h3>
      </div>
      <DetailField heading={t("autofight.fieldResourceId")}>
        <code className="font-mono text-xs">{action.id}</code>
      </DetailField>
      <DetailField heading={t("autofight.fieldActionSteps")}>
        {action.steps.length === 0 ? (
          <span className="text-muted-foreground">{t("autofight.noneValue")}</span>
        ) : (
          <div className="space-y-1.5">
            {action.steps.map((step, index) => (
              <div
                key={`${step.type}:${index}`}
                className="rounded border border-border bg-background/70 p-2"
              >
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                    {index + 1}
                  </span>
                  <span className="font-mono text-xs font-semibold">{step.type}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{step.summary}</p>
              </div>
            ))}
          </div>
        )}
      </DetailField>
    </div>
  );
}

function ConditionFieldsView({
  condition,
  workflow,
  onOpenDetail,
}: {
  condition: ConditionViewModel;
  workflow: WorkflowViewModel;
  onOpenDetail: (resource: DetailResourceRef) => void;
}) {
  const { t } = useAppTranslation();
  const subRefs = [...condition.andRefs, ...condition.orRefs];
  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold">{condition.name}</h3>
        {condition.summary ? (
          <p className="mt-1 text-xs text-muted-foreground">{condition.summary}</p>
        ) : null}
      </div>
      <DetailField heading={t("autofight.fieldResourceId")}>
        <code className="font-mono text-xs">{condition.id}</code>
      </DetailField>
      <DetailField heading={t("autofight.fieldConditionType")}>
        <span className="rounded bg-secondary px-2 py-0.5 font-mono text-xs">
          {condition.type}
        </span>
      </DetailField>
      <DetailField heading={t("autofight.fieldExpression")}>
        <code className="font-mono text-xs">{condition.expression}</code>
      </DetailField>
      {condition.timeout !== undefined ? (
        <DetailField heading={t("autofight.fieldTimeout")}>
          <code className="font-mono text-xs">
            {t("autofight.timeoutMs", { ms: condition.timeout })}
          </code>
        </DetailField>
      ) : null}
      {subRefs.length > 0 ? (
        <DetailField heading={t("autofight.fieldSubConditions")}>
          <div className="flex flex-wrap gap-1.5">
            {subRefs.map((ref) => (
              <button
                key={ref}
                type="button"
                className="rounded border border-border bg-background px-2 py-0.5 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                onClick={() =>
                  onOpenDetail({
                    kind: "condition",
                    id: ref,
                    name: workflow.conditions[ref]?.name ?? ref,
                  })
                }
              >
                {workflow.conditions[ref]?.name ?? ref}
              </button>
            ))}
          </div>
        </DetailField>
      ) : null}
    </div>
  );
}

function ContextualDynamicFieldsForm({
  fields,
  initialRecord,
  disabled,
  onSubmitFields,
}: {
  fields: readonly ContextualFieldDescriptor[];
  initialRecord: Readonly<Record<string, unknown>>;
  disabled: boolean;
  onSubmitFields: (updated: Record<string, unknown>) => void;
}) {
  const { t } = useAppTranslation();
  const [draftValues, setDraftValues] = useState<Record<string, string | boolean>>({});

  useEffect(() => {
    const seeded: Record<string, string | boolean> = {};
    for (const field of fields) {
      const existing = initialRecord[field.name];
      if (field.value_type === "boolean") {
        seeded[field.name] = Boolean(existing);
      } else if (Array.isArray(existing)) {
        seeded[field.name] = existing.join(", ");
      } else if (existing !== undefined && existing !== null) {
        seeded[field.name] = String(existing);
      } else {
        seeded[field.name] = "";
      }
    }
    setDraftValues(seeded);
  }, [fields, initialRecord]);

  if (fields.length === 0) return null;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface-secondary/50 p-2.5 text-xs">
      <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {t("autofight.editSchemaFields")}
      </div>
      {fields.map((field) => {
        const val = draftValues[field.name];
        return (
          <div key={field.name} className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-medium text-foreground">
                {field.name}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {field.value_type}
              </span>
            </div>
            {field.value_type === "enum" && field.enum_values ? (
              <select
                disabled={disabled}
                aria-label={field.name}
                value={typeof val === "string" ? val : ""}
                onChange={(e) =>
                  setDraftValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                }
                className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              >
                <option value="">{t("autofight.noneValue")}</option>
                {field.enum_values.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : field.value_type === "boolean" ? (
              <input
                type="checkbox"
                disabled={disabled}
                aria-label={field.name}
                checked={Boolean(val)}
                onChange={(e) =>
                  setDraftValues((prev) => ({ ...prev, [field.name]: e.target.checked }))
                }
                className="size-4 accent-sky-500 disabled:opacity-50"
              />
            ) : (
              <input
                type={
                  field.value_type === "integer" || field.value_type === "number"
                    ? "number"
                    : "text"
                }
                disabled={disabled}
                aria-label={field.name}
                min={field.min}
                max={field.max}
                value={typeof val === "string" ? val : ""}
                onChange={(e) =>
                  setDraftValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                }
                className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              />
            )}
          </div>
        );
      })}
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          const payload: Record<string, unknown> = {};
          for (const field of fields) {
            const rawVal = draftValues[field.name];
            if (field.value_type === "boolean") {
              payload[field.name] = Boolean(rawVal);
            } else if (field.value_type === "integer") {
              const str = String(rawVal ?? "").trim();
              if (str !== "") payload[field.name] = Number.parseInt(str, 10);
            } else if (field.value_type === "number") {
              const str = String(rawVal ?? "").trim();
              if (str !== "") payload[field.name] = Number(str);
            } else if (field.value_type === "string_array") {
              payload[field.name] = String(rawVal ?? "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            } else if (typeof rawVal === "string" && rawVal.trim() !== "") {
              payload[field.name] = rawVal.trim();
            }
          }
          onSubmitFields(payload);
        }}
        className="w-full rounded-md bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
      >
        {t("autofight.editApplyOperation")}
      </button>
    </div>
  );
}

function ContextualEditView({
  workflow,
  resource,
  onOpenDetail,
}: {
  workflow: WorkflowViewModel;
  resource: DetailResourceRef;
  onOpenDetail: (resource: DetailResourceRef) => void;
}) {
  const { t } = useAppTranslation();
  const rawJson = useAutoFightAuthoringStore((s) => s.rawJson);
  const draftSha256 = useAutoFightAuthoringStore((s) => s.draftSha256);
  const writerLease = useAutoFightAuthoringStore((s) => s.writerLease);
  const wasmStatus = useAutoFightAuthoringStore((s) => s.wasmStatus);
  const busy = useAutoFightAuthoringStore((s) => s.busy);
  const lastDiagnostics = useAutoFightAuthoringStore((s) => s.lastDiagnostics);
  const lastError = useAutoFightAuthoringStore((s) => s.lastError);
  const applyOperations = useAutoFightAuthoringStore((s) => s.applyOperations);

  const [schema, setSchema] = useState<ContextualSchemaResult | null>(null);
  const [schemaUnavailable, setSchemaUnavailable] = useState(false);
  const [renameValue, setRenameValue] = useState(resource.name);
  const [newStateName, setNewStateName] = useState("");
  const [newCondId, setNewCondId] = useState("");
  const [newNextStateId, setNewNextStateId] = useState("");
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);

  const stateModel = resource.kind === "state" ? workflow.states[resource.id] : undefined;
  const actionModel = resource.kind === "action" ? workflow.actions[resource.id] : undefined;
  const conditionModel =
    resource.kind === "condition" ? workflow.conditions[resource.id] : undefined;

  useEffect(() => {
    setRenameValue(resource.name);
    setSelectedStepIdx(0);
  }, [resource.id, resource.kind, resource.name]);

  const activeStepType = actionModel?.steps[selectedStepIdx]?.type;
  const activeConditionType = conditionModel?.type;

  useEffect(() => {
    let cancelled = false;
    if (!rawJson) return;
    const partialInput =
      resource.kind === "action" && activeStepType
        ? { t: activeStepType }
        : resource.kind === "condition" && activeConditionType
          ? { type: activeConditionType }
          : undefined;
    void getContextualSchema({
      rawJson,
      target: { kind: resource.kind, id: resource.id },
      partialInput,
    }).then((res) => {
      if (cancelled) return;
      if (res.status === "ok") {
        setSchema(res.data);
        setSchemaUnavailable(false);
      } else if (res.status === "unavailable") {
        setSchema(null);
        setSchemaUnavailable(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeConditionType,
    activeStepType,
    draftSha256,
    rawJson,
    resource.id,
    resource.kind,
  ]);

  const isMcpLocked = writerLease === "mcp";
  const isWasmMissing = wasmStatus === "unavailable" || schemaUnavailable;
  const isDisabled = busy || isMcpLocked || isWasmMissing;

  const stateNames = useMemo(
    () =>
      schema && schema.state_names.length > 0
        ? schema.state_names
        : Object.keys(workflow.states),
    [schema, workflow.states]
  );
  const actionNames = useMemo(
    () =>
      schema && schema.action_names.length > 0
        ? schema.action_names
        : Object.keys(workflow.actions),
    [schema, workflow.actions]
  );
  const conditionNames = useMemo(
    () =>
      schema && schema.condition_names.length > 0
        ? schema.condition_names
        : Object.keys(workflow.conditions),
    [schema, workflow.conditions]
  );

  const runBatch = async (
    ops: readonly TypedDomainOperation[],
    afterSuccess?: () => void
  ) => {
    const outcome = await applyOperations(ops);
    if (outcome.applied) {
      toast.success(t("autofight.editOperationApplied"));
      afterSuccess?.();
    } else if (outcome.reason === "MCP_LEASE_ACTIVE") {
      toast.error(t("autofight.editLockedByMcp"));
    } else if (outcome.reason === "WASM_UNAVAILABLE") {
      toast.error(t("autofight.editLockedWasmUnavailable"));
    } else {
      toast.error(t("autofight.editOperationRejected"));
    }
  };

  return (
    <div className="space-y-3 text-xs">
      {isMcpLocked ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-700 dark:text-amber-300"
        >
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("autofight.editLockedByMcp")}</span>
        </div>
      ) : isWasmMissing ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-border bg-surface-secondary p-2.5 text-muted-foreground"
        >
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("autofight.editLockedWasmUnavailable")}</span>
        </div>
      ) : schema?.baas_cpp_commit || schema?.resource_identity ? (
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
          <span>{t("autofight.editWasmActive")}</span>
          <code className="font-mono">
            {(schema.baas_cpp_commit ?? schema.resource_identity ?? "").slice(0, 8)}
          </code>
        </div>
      ) : null}

      {resource.kind === "workflow" ? (
        <div className="space-y-2.5">
          <DetailField heading={t("autofight.fieldStartState")}>
            <select
              disabled={isDisabled}
              aria-label={t("autofight.fieldStartState")}
              value={workflow.startStateId}
              onChange={(e) => {
                const nextStart = e.target.value;
                if (nextStart && nextStart !== workflow.startStateId) {
                  void runBatch([{ op: "set_start_state", state_name: nextStart }]);
                }
              }}
              className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
            >
              {stateNames.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </DetailField>

          <DetailField heading={t("autofight.editAddState")}>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={isDisabled}
                value={newStateName}
                onChange={(e) => setNewStateName(e.target.value)}
                placeholder={t("autofight.editNewStatePlaceholder")}
                aria-label={t("autofight.editNewStatePlaceholder")}
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              />
              <button
                type="button"
                disabled={isDisabled || !newStateName.trim()}
                onClick={() => {
                  const clean = newStateName.trim();
                  if (!clean) return;
                  void runBatch([{ op: "create_state", name: clean }], () => {
                    setNewStateName("");
                    onOpenDetail({ kind: "state", id: clean, name: clean });
                  });
                }}
                className="inline-flex h-7 items-center gap-1 rounded bg-sky-600 px-2.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Plus className="size-3" aria-hidden="true" />
                <span>{t("autofight.editCreateBtn")}</span>
              </button>
            </div>
          </DetailField>
        </div>
      ) : null}

      {resource.kind === "state" && stateModel ? (
        <div className="space-y-2.5">
          <DetailField heading={t("autofight.editRenameLabel")}>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={isDisabled}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                aria-label={t("autofight.editRenameLabel")}
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              />
              <button
                type="button"
                disabled={
                  isDisabled || !renameValue.trim() || renameValue.trim() === stateModel.id
                }
                onClick={() => {
                  const targetName = renameValue.trim();
                  void runBatch(
                    [{ op: "rename_state", old_name: stateModel.id, new_name: targetName }],
                    () => onOpenDetail({ kind: "state", id: targetName, name: targetName })
                  );
                }}
                className="h-7 rounded border border-border bg-secondary px-2.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
              >
                {t("autofight.editRenameBtn")}
              </button>
            </div>
          </DetailField>

          <DetailField heading={t("autofight.actionLabel")}>
            <select
              disabled={isDisabled}
              aria-label={t("autofight.actionLabel")}
              value={stateModel.actionId ?? ""}
              onChange={(e) => {
                const chosen = e.target.value;
                if (!chosen) {
                  void runBatch([{ op: "clear_state_action", state_name: stateModel.id }]);
                } else {
                  void runBatch([
                    {
                      op: "set_state_action",
                      state_name: stateModel.id,
                      action_name: chosen,
                    },
                  ]);
                }
              }}
              className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
            >
              <option value="">{t("autofight.noAction")}</option>
              {actionNames.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </DetailField>

          <DetailField heading={t("autofight.transferDefault")}>
            <select
              disabled={isDisabled}
              aria-label={t("autofight.transferDefault")}
              value={stateModel.defaultTransition ?? ""}
              onChange={(e) => {
                const chosen = e.target.value;
                if (!chosen) {
                  void runBatch([
                    { op: "clear_default_transition", state_name: stateModel.id },
                  ]);
                } else {
                  void runBatch([
                    {
                      op: "set_default_transition",
                      state_name: stateModel.id,
                      target_state: chosen,
                    },
                  ]);
                }
              }}
              className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
            >
              <option value="">{t("autofight.noneValue")}</option>
              {stateNames.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </DetailField>

          <DetailField heading={t("autofight.transferActionFail")}>
            <select
              disabled={isDisabled}
              aria-label={t("autofight.transferActionFail")}
              value={stateModel.actionFailTransition ?? ""}
              onChange={(e) => {
                const chosen = e.target.value;
                if (!chosen) {
                  void runBatch([
                    { op: "clear_action_fail_transition", state_name: stateModel.id },
                  ]);
                } else {
                  void runBatch([
                    {
                      op: "set_action_fail_transition",
                      state_name: stateModel.id,
                      target_state: chosen,
                    },
                  ]);
                }
              }}
              className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
            >
              <option value="">{t("autofight.noneValue")}</option>
              {stateNames.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </DetailField>

          <DetailField heading={t("autofight.fieldOrderedConditions")}>
            <div className="space-y-2">
              {stateModel.transitions.map((tr, index) => (
                <div
                  key={`${tr.conditionId}:${index}`}
                  className="flex items-center justify-between gap-1 rounded border border-border bg-background p-1.5"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <span className="mr-1 font-mono text-[10px] text-muted-foreground">
                      #{index + 1}
                    </span>
                    <span className="font-medium">{tr.conditionId}</span>
                    <span className="mx-1 text-muted-foreground">→</span>
                    <span>{tr.nextStateId}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={isDisabled || index === 0}
                      aria-label={t("autofight.editMoveUp")}
                      onClick={() =>
                        void runBatch([
                          {
                            op: "move_condition_transition",
                            state_name: stateModel.id,
                            from_index: index,
                            to_index: index - 1,
                          },
                        ])
                      }
                      className="rounded p-1 hover:bg-accent disabled:opacity-40"
                    >
                      <ArrowUp className="size-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isDisabled || index >= stateModel.transitions.length - 1}
                      aria-label={t("autofight.editMoveDown")}
                      onClick={() =>
                        void runBatch([
                          {
                            op: "move_condition_transition",
                            state_name: stateModel.id,
                            from_index: index,
                            to_index: index + 1,
                          },
                        ])
                      }
                      className="rounded p-1 hover:bg-accent disabled:opacity-40"
                    >
                      <ArrowDown className="size-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isDisabled}
                      aria-label={t("autofight.editDeleteBtn")}
                      onClick={() =>
                        void runBatch([
                          {
                            op: "delete_condition_transition",
                            state_name: stateModel.id,
                            index,
                          },
                        ])
                      }
                      className="rounded p-1 text-destructive hover:bg-destructive/10 disabled:opacity-40"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="grid grid-cols-1 gap-1.5 pt-1">
                <select
                  disabled={isDisabled}
                  aria-label={t("autofight.sectionConditions")}
                  value={newCondId}
                  onChange={(e) => setNewCondId(e.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
                >
                  <option value="">{t("autofight.editSelectCondition")}</option>
                  {conditionNames.map((cond) => (
                    <option key={cond} value={cond}>
                      {cond}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <select
                    disabled={isDisabled}
                    aria-label={t("autofight.sectionStates")}
                    value={newNextStateId}
                    onChange={(e) => setNewNextStateId(e.target.value)}
                    className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
                  >
                    <option value="">{t("autofight.editSelectTargetState")}</option>
                    {stateNames.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isDisabled || !newCondId || !newNextStateId}
                    onClick={() =>
                      void runBatch(
                        [
                          {
                            op: "insert_condition_transition",
                            state_name: stateModel.id,
                            condition_name: newCondId,
                            target_state: newNextStateId,
                          },
                        ],
                        () => {
                          setNewCondId("");
                          setNewNextStateId("");
                        }
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded bg-sky-600 px-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                    <span>{t("autofight.editAddBtn")}</span>
                  </button>
                </div>
              </div>
            </div>
          </DetailField>

          <button
            type="button"
            disabled={isDisabled}
            onClick={() =>
              void runBatch([{ op: "delete_state", name: stateModel.id }], () =>
                onOpenDetail({ kind: "workflow", id: workflow.id, name: workflow.name })
              )
            }
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.editDeleteResource")}</span>
          </button>
        </div>
      ) : null}

      {resource.kind === "action" && actionModel ? (
        <div className="space-y-2.5">
          <DetailField heading={t("autofight.editRenameLabel")}>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={isDisabled}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                aria-label={t("autofight.editRenameLabel")}
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              />
              <button
                type="button"
                disabled={
                  isDisabled || !renameValue.trim() || renameValue.trim() === actionModel.id
                }
                onClick={() => {
                  const targetName = renameValue.trim();
                  void runBatch(
                    [{ op: "rename_action", old_name: actionModel.id, new_name: targetName }],
                    () => onOpenDetail({ kind: "action", id: targetName, name: targetName })
                  );
                }}
                className="h-7 rounded border border-border bg-secondary px-2.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
              >
                {t("autofight.editRenameBtn")}
              </button>
            </div>
          </DetailField>

          {actionModel.steps.length > 0 ? (
            <DetailField heading={t("autofight.fieldActionSteps")}>
              <select
                disabled={isDisabled}
                aria-label={t("autofight.fieldActionSteps")}
                value={String(selectedStepIdx)}
                onChange={(e) => setSelectedStepIdx(Number.parseInt(e.target.value, 10) || 0)}
                className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              >
                {actionModel.steps.map((step, idx) => (
                  <option key={`${step.type}:${idx}`} value={String(idx)}>
                    #{idx + 1} {step.type}
                  </option>
                ))}
              </select>
            </DetailField>
          ) : null}

          {schema && schema.fields.length > 0 && actionModel.steps[selectedStepIdx] ? (
            <ContextualDynamicFieldsForm
              fields={schema.fields}
              initialRecord={
                isPlainRecord(actionModel.steps[selectedStepIdx].raw)
                  ? (actionModel.steps[selectedStepIdx].raw as Record<string, unknown>)
                  : {}
              }
              disabled={isDisabled}
              onSubmitFields={(updatedFields) =>
                void runBatch([
                  {
                    op: "update_action_step",
                    action_name: actionModel.id,
                    index: selectedStepIdx,
                    fields: updatedFields,
                  },
                ])
              }
            />
          ) : null}

          <button
            type="button"
            disabled={isDisabled}
            onClick={() =>
              void runBatch([{ op: "delete_action", name: actionModel.id }], () =>
                onOpenDetail({ kind: "workflow", id: workflow.id, name: workflow.name })
              )
            }
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.editDeleteResource")}</span>
          </button>
        </div>
      ) : null}

      {resource.kind === "condition" && conditionModel ? (
        <div className="space-y-2.5">
          <DetailField heading={t("autofight.editRenameLabel")}>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={isDisabled}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                aria-label={t("autofight.editRenameLabel")}
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground disabled:opacity-50"
              />
              <button
                type="button"
                disabled={
                  isDisabled ||
                  !renameValue.trim() ||
                  renameValue.trim() === conditionModel.id
                }
                onClick={() => {
                  const targetName = renameValue.trim();
                  void runBatch(
                    [
                      {
                        op: "rename_condition",
                        old_name: conditionModel.id,
                        new_name: targetName,
                      },
                    ],
                    () => onOpenDetail({ kind: "condition", id: targetName, name: targetName })
                  );
                }}
                className="h-7 rounded border border-border bg-secondary px-2.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
              >
                {t("autofight.editRenameBtn")}
              </button>
            </div>
          </DetailField>

          <ContextualDynamicFieldsForm
            fields={
              schema && schema.fields.length > 0
                ? schema.fields
                : [{ name: "timeout", value_type: "integer", min: 0 }]
            }
            initialRecord={
              isPlainRecord(conditionModel.raw)
                ? (conditionModel.raw as Record<string, unknown>)
                : {}
            }
            disabled={isDisabled}
            onSubmitFields={(updatedFields) =>
              void runBatch([
                {
                  op: "update_condition",
                  name: conditionModel.id,
                  fields: updatedFields,
                },
              ])
            }
          />

          <button
            type="button"
            disabled={isDisabled}
            onClick={() =>
              void runBatch([{ op: "delete_condition", name: conditionModel.id }], () =>
                onOpenDetail({ kind: "workflow", id: workflow.id, name: workflow.name })
              )
            }
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.editDeleteResource")}</span>
          </button>
        </div>
      ) : null}

      {lastError ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-destructive">
          {lastError}
        </div>
      ) : null}

      {lastDiagnostics.length > 0 ? (
        <div className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5">
          <div className="flex items-center gap-1 font-semibold text-destructive">
            <AlertCircle className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.tabDiagnostics")}</span>
          </div>
          {lastDiagnostics.map((diag, idx) => (
            <div
              key={`${diag.code}:${diag.path}:${idx}`}
              className="rounded border border-border bg-background/80 p-1.5 text-[11px]"
            >
              <div className="font-mono font-semibold text-destructive">
                [{diag.severity.toUpperCase()}] {diag.code} · {diag.path}
              </div>
              <div className="text-muted-foreground">{diag.message}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DetailContent({ workflow, resource, onOpenDetail }: DetailContentProps) {
  const { t } = useAppTranslation();
  const [view, setView] = useState<SubView>("fields");
  const exists = resourceExists(workflow, resource);
  const rawValue = useMemo(() => getResourceRawValue(workflow, resource), [resource, workflow]);
  const usages = useMemo(() => getUsageEntries(workflow, resource), [resource, workflow]);

  useEffect(() => {
    setView("fields");
    const anchorId = resource.anchorId;
    if (!anchorId || typeof document === "undefined") return;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById(getDetailAnchorDomId(anchorId))
        ?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [resource]);

  if (!exists) {
    return (
      <div className="p-4 text-xs text-muted-foreground" role="status">
        {t("autofight.resourceNotFound", { id: resource.id })}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() => setView("fields")}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            view === "fields"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <ListTree className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailFields")}</span>
        </button>
        <button
          type="button"
          onClick={() => setView("edit")}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            view === "edit"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailEdit")}</span>
        </button>
        <button
          type="button"
          onClick={() => setView("json")}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            view === "json"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Code2 className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailJson")}</span>
        </button>
        <button
          type="button"
          onClick={() => setView("usage")}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            view === "usage"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Link2 className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailUsage")}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {view === "fields" && resource.kind === "workflow" ? (
          <WorkflowFieldsView workflow={workflow} onOpenDetail={onOpenDetail} />
        ) : null}
        {view === "fields" && resource.kind === "state" && workflow.states[resource.id] ? (
          <StateFieldsView
            state={workflow.states[resource.id]}
            workflow={workflow}
            anchorId={resource.anchorId}
            onOpenDetail={onOpenDetail}
          />
        ) : null}
        {view === "fields" && resource.kind === "action" && workflow.actions[resource.id] ? (
          <ActionFieldsView action={workflow.actions[resource.id]} />
        ) : null}
        {view === "fields" &&
        resource.kind === "condition" &&
        workflow.conditions[resource.id] ? (
          <ConditionFieldsView
            condition={workflow.conditions[resource.id]}
            workflow={workflow}
            onOpenDetail={onOpenDetail}
          />
        ) : null}

        {view === "edit" ? (
          <ContextualEditView
            workflow={workflow}
            resource={resource}
            onOpenDetail={onOpenDetail}
          />
        ) : null}

        {view === "json" ? (
          <pre className="overflow-x-auto rounded-lg border border-border bg-surface-secondary p-3 font-mono text-[11px] leading-5 text-foreground">
            {JSON.stringify(rawValue, null, 2)}
          </pre>
        ) : null}

        {view === "usage" ? (
          <div className="space-y-2">
            {resource.kind === "workflow" ? (
              <p className="text-xs text-muted-foreground">{t("autofight.usageRootHint")}</p>
            ) : usages.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("autofight.usageEmpty")}</p>
            ) : (
              usages.map((usage) => (
                <button
                  key={usage.key}
                  type="button"
                  onClick={() =>
                    onOpenDetail({
                      kind: "state",
                      id: usage.stateId,
                      name: usage.stateName,
                      anchorId: usage.anchorId,
                    })
                  }
                  className="flex w-full items-center justify-between rounded-lg border border-border bg-surface-secondary/50 p-2.5 text-left text-xs transition-colors hover:border-sky-500/50 hover:bg-accent"
                >
                  <span className="font-medium text-foreground">{usage.stateName}</span>
                  <span className="text-muted-foreground">
                    {usage.slotKind === "action"
                      ? t("autofight.actionLabel")
                      : usage.slotKind === "default"
                        ? t("autofight.transferDefault")
                        : usage.slotKind === "action-fail"
                          ? t("autofight.transferActionFail")
                          : `#${usage.index ?? 1}`}
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
