import { memo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from "@xyflow/react";

import type { TransitionFlowEdge } from "@/features/auto-fight/graph/flowTypes";
import { useAppTranslation } from "@/shared/useAppTranslation";

export function getRuntimeEdgeClass(isPaused: boolean): string {
  return `auto-fight-edge-runtime${isPaused ? " is-paused" : ""}`;
}

export const TransitionEdge = memo(function TransitionEdge(
  props: EdgeProps<TransitionFlowEdge>
) {
  const { t } = useAppTranslation();
  const [path, labelX, labelY] = getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
    curvature: 0.32,
  });
  const data = props.data;
  if (data === undefined) {
    return null;
  }

  const displayText =
    data.kind === "action-fail"
      ? t("autofight.transferActionFail")
      : data.kind === "default"
        ? t("autofight.transferDefault")
        : `${data.index + 1}. ${data.conditionName ?? data.conditionId ?? ""}`;

  function openDetail(): void {
    if (data === undefined) return;
    if (data.kind === "condition" && data.conditionId !== undefined) {
      data.onOpenDetail({
        kind: "condition",
        id: data.conditionId,
        name: data.conditionName ?? data.conditionId,
      });
      return;
    }
    data.onOpenDetail({
      kind: "state",
      id: props.source,
      name: data.sourceStateName,
      anchorId: props.id,
    });
  }

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        className={`auto-fight-edge is-${data.kind}`}
        interactionWidth={22}
      />
      {data.isActive ? (
        <path
          d={path}
          className={getRuntimeEdgeClass(data.runtimeStatus === "paused")}
          aria-hidden="true"
        />
      ) : null}
      <EdgeLabelRenderer>
        <button
          type="button"
          className={`auto-fight-edge-label nodrag nopan is-${data.kind}`}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
          aria-label={t("autofight.inspectEdge", { name: displayText })}
          onClick={openDetail}
        >
          {displayText}
        </button>
      </EdgeLabelRenderer>
    </>
  );
});
