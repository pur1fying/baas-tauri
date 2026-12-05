import { memo, type MouseEvent } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Play,
  Square,
  Zap,
} from "lucide-react";

import type { StateFlowNode, StateNodeData } from "@/features/auto-fight/graph/flowTypes";
import type { TransitionKind } from "@/features/auto-fight/model/workflow";
import { useAppTranslation } from "@/shared/useAppTranslation";

interface TransferRow {
  id: string;
  kind: TransitionKind;
  index: number;
  targetName: string;
  conditionId?: string;
  conditionName?: string;
}

function getTransferRows(data: StateNodeData): TransferRow[] {
  const { state } = data.graphNode;
  const rows: TransferRow[] = [];
  if (state.actionFailTransition !== undefined) {
    rows.push({
      id: `${state.id}:action-fail:0`,
      kind: "action-fail",
      index: 0,
      targetName:
        data.workflow.states[state.actionFailTransition]?.name ?? state.actionFailTransition,
    });
  }
  state.transitions.forEach((transition, index) => {
    rows.push({
      id: `${state.id}:condition:${index}`,
      kind: "condition",
      index,
      targetName:
        data.workflow.states[transition.nextStateId]?.name ?? transition.nextStateId,
      conditionId: transition.conditionId,
      conditionName:
        data.workflow.conditions[transition.conditionId]?.name ?? transition.conditionId,
    });
  });
  if (state.defaultTransition !== undefined) {
    rows.push({
      id: `${state.id}:default:0`,
      kind: "default",
      index: 0,
      targetName:
        data.workflow.states[state.defaultTransition]?.name ?? state.defaultTransition,
    });
  }
  return rows;
}

function stopPropagation(event: MouseEvent): void {
  event.stopPropagation();
}

export const StateNode = memo(function StateNode({
  data,
  selected,
}: NodeProps<StateFlowNode>) {
  const { t } = useAppTranslation();
  const { graphNode, workflow, direction } = data;
  const { state } = graphNode;
  const action =
    state.actionId === undefined
      ? undefined
      : (workflow.actions[state.actionId] ?? {
          id: state.actionId,
          name: state.actionId,
        });
  const transfers = getTransferRows(data);
  const horizontal = direction === "left-to-right";
  const actionRunning =
    data.activeActionId !== undefined && data.activeActionId === state.actionId;

  return (
    <article
      className="auto-fight-state-node"
      data-selected={selected ? "true" : "false"}
      data-runtime={data.runtimeRole}
      data-runtime-status={data.runtimeStatus}
    >
      <Handle
        type="target"
        position={horizontal ? Position.Left : Position.Top}
        className="auto-fight-port auto-fight-port-target"
        isConnectable={false}
      />
      <header className="auto-fight-node-header">
        <button
          type="button"
          className="auto-fight-node-title nodrag"
          aria-label={t("autofight.inspectState", { name: state.name })}
          onClick={() =>
            data.onOpenDetail({ kind: "state", id: state.id, name: state.name })
          }
        >
          <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{state.name}</span>
        </button>
        <div className="auto-fight-node-badges">
          {graphNode.isStart ? (
            <span className="auto-fight-node-badge is-start">
              <Play aria-hidden="true" />
              <span>{t("autofight.badgeStart")}</span>
            </span>
          ) : null}
          {graphNode.terminalKind === "definite-end" ? (
            <span className="auto-fight-node-badge is-end">
              <Square aria-hidden="true" />
              <span>{t("autofight.badgeEnd")}</span>
            </span>
          ) : null}
          {graphNode.terminalKind === "success-end" ? (
            <span className="auto-fight-node-badge is-success-end">
              <CheckCircle2 aria-hidden="true" />
              <span>{t("autofight.badgeSuccessEnd")}</span>
            </span>
          ) : null}
        </div>
      </header>
      <div className="auto-fight-node-description">
        {state.summary || t("autofight.noDescription")}
      </div>
      <div
        className="auto-fight-node-action-row"
        data-action-running={actionRunning ? "true" : undefined}
      >
        <Zap className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="auto-fight-row-kind">{t("autofight.actionLabel")}</span>
        {action === undefined ? (
          <span className="auto-fight-row-muted">{t("autofight.noAction")}</span>
        ) : (
          <button
            type="button"
            className="auto-fight-resource-link nodrag"
            aria-label={t("autofight.inspectAction", { name: action.name })}
            onClick={(event) => {
              stopPropagation(event);
              data.onOpenDetail({ kind: "action", id: action.id, name: action.name });
            }}
          >
            {action.name}
          </button>
        )}
      </div>
      <div className="auto-fight-transfer-list">
        {transfers.map((transfer) => {
          const conditionId = transfer.conditionId;
          const transferText =
            transfer.kind === "action-fail"
              ? t("autofight.transferActionFail")
              : transfer.kind === "default"
                ? t("autofight.transferDefault")
                : `${transfer.index + 1}. ${transfer.conditionName ?? ""}`;

          return (
            <div
              className={`auto-fight-transfer-row is-${transfer.kind}`}
              key={transfer.id}
            >
              {transfer.kind === "action-fail" ? (
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              {conditionId === undefined ? (
                <button
                  type="button"
                  className="auto-fight-transfer-label nodrag"
                  aria-label={t("autofight.inspectState", { name: state.name })}
                  onClick={(event) => {
                    stopPropagation(event);
                    data.onOpenDetail({
                      kind: "state",
                      id: state.id,
                      name: state.name,
                      anchorId: transfer.id,
                    });
                  }}
                >
                  {transferText}
                </button>
              ) : (
                <button
                  type="button"
                  className="auto-fight-transfer-label nodrag"
                  aria-label={t("autofight.inspectCondition", {
                    name: transfer.conditionName ?? conditionId,
                  })}
                  onClick={(event) => {
                    stopPropagation(event);
                    data.onOpenDetail({
                      kind: "condition",
                      id: conditionId,
                      name: transfer.conditionName ?? conditionId,
                    });
                  }}
                >
                  {transferText}
                </button>
              )}
              <span className="auto-fight-transfer-target">→ {transfer.targetName}</span>
              {horizontal ? (
                <Handle
                  type="source"
                  id={transfer.id}
                  position={Position.Right}
                  className={`auto-fight-port is-${transfer.kind}`}
                  isConnectable={false}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      {!horizontal && transfers.length > 0 ? (
        <div className="auto-fight-bottom-ports" aria-hidden="true">
          {transfers.map((transfer, index) => (
            <Handle
              key={transfer.id}
              type="source"
              id={transfer.id}
              position={Position.Bottom}
              className={`auto-fight-port is-${transfer.kind}`}
              style={{ left: `${((index + 1) / (transfers.length + 1)) * 100}%` }}
              isConnectable={false}
            />
          ))}
        </div>
      ) : null}
    </article>
  );
});
