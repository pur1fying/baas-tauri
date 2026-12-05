import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Code2, GitBranch, Link2, ListTree, Zap } from "lucide-react";

import type { DetailResourceRef } from "@/features/auto-fight/details/detailTabsReducer";
import type {
  ActionViewModel,
  ConditionViewModel,
  StateViewModel,
  WorkflowViewModel,
} from "@/features/auto-fight/model/workflow";
import { useAppTranslation } from "@/shared/useAppTranslation";

interface DetailContentProps {
  readonly workflow: WorkflowViewModel;
  readonly resource: DetailResourceRef;
  readonly onOpenDetail: (resource: DetailResourceRef) => void;
}

type SubView = "fields" | "json" | "usage";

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
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() => setView("fields")}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            view === "fields"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <ListTree className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailFields")}</span>
        </button>
        <button
          type="button"
          onClick={() => setView("json")}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            view === "json"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <Code2 className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.detailJson")}</span>
        </button>
        <button
          type="button"
          onClick={() => setView("usage")}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            view === "usage"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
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
