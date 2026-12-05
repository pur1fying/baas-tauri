import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ForwardedRef,
} from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeChange,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useTheme } from "@/context/ThemeProvider";
import { useUISetting } from "@/context/UISettingsProvider";
import type { DetailResourceRef } from "@/features/auto-fight/details/detailTabsReducer";
import {
  applyRuntimeOverlay,
  createFlowElements,
} from "@/features/auto-fight/graph/createFlowElements";
import type {
  StateFlowNode,
  TransitionFlowEdge,
} from "@/features/auto-fight/graph/flowTypes";
import type { RuntimeVisualState } from "@/features/auto-fight/graph/runtimeTypes";
import { StateNode } from "@/features/auto-fight/graph/StateNode";
import { TransitionEdge } from "@/features/auto-fight/graph/TransitionEdge";
import type { LayoutDirection, WorkflowViewModel } from "@/features/auto-fight/model/workflow";
import { useAppTranslation } from "@/shared/useAppTranslation";

const NODE_TYPES = { state: StateNode } satisfies NodeTypes;
const EDGE_TYPES = { transition: TransitionEdge } satisfies EdgeTypes;

export interface StateGraphHandle {
  readonly fitView: () => Promise<boolean>;
}

export interface StateGraphProps {
  readonly workflow: WorkflowViewModel;
  readonly direction: LayoutDirection;
  readonly runtimeState: RuntimeVisualState;
  readonly onOpenDetail: (resource: DetailResourceRef) => void;
  readonly followActiveState?: boolean;
}

interface StateGraphCanvasProps extends StateGraphProps {
  readonly graphRef: ForwardedRef<StateGraphHandle>;
}

function getMotionDuration(lowPerformanceMode: boolean): number {
  if (lowPerformanceMode) return 0;
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return 0;
  }
  return 260;
}

function StateGraphCanvas({
  workflow,
  direction,
  runtimeState,
  onOpenDetail,
  followActiveState = false,
  graphRef,
}: StateGraphCanvasProps) {
  const { t } = useAppTranslation();
  const { theme } = useTheme();
  const lowPerformanceMode = useUISetting((settings) => settings.lowPerformanceMode);
  const [initialElements] = useState(() =>
    createFlowElements(workflow, direction, runtimeState, onOpenDetail)
  );
  const runtimeRef = useRef(runtimeState);
  const [nodes, setNodes] = useState<StateFlowNode[]>(initialElements.nodes);
  const [edges, setEdges] = useState<TransitionFlowEdge[]>(initialElements.edges);
  const { fitView, getNode } = useReactFlow<StateFlowNode, TransitionFlowEdge>();

  const fitGraph = useCallback(
    () => fitView({ padding: 0.16, duration: getMotionDuration(lowPerformanceMode) }),
    [fitView, lowPerformanceMode]
  );

  useImperativeHandle(graphRef, () => ({ fitView: fitGraph }), [fitGraph]);

  useEffect(() => {
    const elements = createFlowElements(workflow, direction, runtimeRef.current, onOpenDetail);
    setNodes(elements.nodes);
    setEdges(elements.edges);
    const frame = requestAnimationFrame(() => void fitGraph());
    return () => cancelAnimationFrame(frame);
  }, [direction, fitGraph, onOpenDetail, workflow]);

  useEffect(() => {
    runtimeRef.current = runtimeState;
    setNodes((currentNodes) => applyRuntimeOverlay(currentNodes, [], runtimeState).nodes);
    setEdges((currentEdges) => applyRuntimeOverlay([], currentEdges, runtimeState).edges);
  }, [runtimeState]);

  useEffect(() => {
    if (!followActiveState || runtimeState.activeStateId === undefined) return;
    const activeNode = getNode(runtimeState.activeStateId);
    if (activeNode === undefined) return;
    const frame = requestAnimationFrame(() =>
      void fitView({
        nodes: [activeNode],
        padding: 0.7,
        duration: getMotionDuration(lowPerformanceMode),
        maxZoom: 1.1,
      })
    );
    return () => cancelAnimationFrame(frame);
  }, [fitView, followActiveState, getNode, lowPerformanceMode, runtimeState.activeStateId]);

  return (
    <ReactFlow<StateFlowNode, TransitionFlowEdge>
      proOptions={{ hideAttribution: true }}
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      colorMode={theme === "dark" ? "dark" : theme === "light" ? "light" : "system"}
      onNodesChange={(changes: NodeChange<StateFlowNode>[]) =>
        setNodes((current) => applyNodeChanges(changes, current))
      }
      onEdgesChange={(changes: EdgeChange<TransitionFlowEdge>[]) =>
        setEdges((current) => applyEdgeChanges(changes, current))
      }
      ariaLabelConfig={{
        "controls.zoomIn.ariaLabel": t("workflow.zoomIn"),
        "controls.zoomOut.ariaLabel": t("workflow.zoomOut"),
        "controls.fitView.ariaLabel": t("workflow.fitView"),
      }}
      nodesConnectable={false}
      edgesReconnectable={false}
      deleteKeyCode={null}
      zoomOnDoubleClick={false}
      fitView
      minZoom={0.2}
      maxZoom={1.8}
      className="auto-fight-flow"
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
      <Controls position="bottom-left" showInteractive={false} />
      <MiniMap pannable zoomable position="bottom-right" nodeBorderRadius={8} />
    </ReactFlow>
  );
}

export const StateGraph = forwardRef<StateGraphHandle, StateGraphProps>(
  function StateGraph(props, ref) {
    const { t } = useAppTranslation();
    return (
      <div className="auto-fight-graph" aria-label={t("autofight.graphAriaLabel")}>
        <ReactFlowProvider>
          <StateGraphCanvas {...props} graphRef={ref} />
        </ReactFlowProvider>
      </div>
    );
  }
);
