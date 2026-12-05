import type { Edge, Node } from "@xyflow/react";

import type { DetailResourceRef } from "@/features/auto-fight/details/detailTabsReducer";
import type { GraphNodeView } from "@/features/auto-fight/graph/graphProjection";
import type { RuntimeStatus } from "@/features/auto-fight/graph/runtimeTypes";
import type {
  LayoutDirection,
  TransitionKind,
  WorkflowViewModel,
} from "@/features/auto-fight/model/workflow";

export interface StateNodeData extends Record<string, unknown> {
  graphNode: GraphNodeView;
  workflow: WorkflowViewModel;
  direction: LayoutDirection;
  runtimeRole: "idle" | "active" | "pending" | "visited";
  runtimeStatus: RuntimeStatus;
  activeActionId?: string;
  onOpenDetail: (resource: DetailResourceRef) => void;
}

export interface TransitionEdgeData extends Record<string, unknown> {
  kind: TransitionKind;
  index: number;
  conditionId?: string;
  conditionName?: string;
  sourceStateName: string;
  isActive: boolean;
  runtimeStatus: RuntimeStatus;
  onOpenDetail: (resource: DetailResourceRef) => void;
}

export type StateFlowNode = Node<StateNodeData, "state">;
export type TransitionFlowEdge = Edge<TransitionEdgeData, "transition">;
