import { describe, expect, it } from "vitest";

import {
  applyRuntimeOverlay,
  classifyState,
  createEdgeId,
  createFlowElements,
  INITIAL_RUNTIME_STATE,
  layoutGraph,
  parseAxisJsonToViewModel,
  projectWorkflowToGraph,
  SAMPLE_WORKFLOW,
  SAMPLE_WORKFLOW_JSON,
} from "@/features/auto-fight";

describe("graphProjection and layoutGraph", () => {
  it("classifies definite terminal, success-end with failure escape, and normal states", () => {
    expect(classifyState(SAMPLE_WORKFLOW.states.victory_end)).toBe("definite-end");
    expect(classifyState(SAMPLE_WORKFLOW.states.timeout_end)).toBe("definite-end");
    expect(classifyState(SAMPLE_WORKFLOW.states.finisher_shot)).toBe("success-end");
    expect(classifyState(SAMPLE_WORKFLOW.states.opening)).toBe("normal");
    expect(classifyState(SAMPLE_WORKFLOW.states.restart_loop)).toBe("normal");
  });

  it("projects unique start_state marker and all three distinct transfer port kinds", () => {
    const projection = projectWorkflowToGraph(SAMPLE_WORKFLOW);
    const startNodes = projection.nodes.filter((n) => n.isStart);
    expect(startNodes).toHaveLength(1);
    expect(startNodes[0]?.id).toBe("opening");

    const openingEdges = projection.edges.filter((e) => e.source === "opening");
    expect(openingEdges.map((e) => e.id)).toEqual([
      createEdgeId("opening", "action-fail", 0),
      createEdgeId("opening", "condition", 0),
      createEdgeId("opening", "default", 0),
    ]);
    expect(openingEdges.map((e) => e.sourceHandle)).toEqual([
      "opening:action-fail:0",
      "opening:condition:0",
      "opening:default:0",
    ]);
  });

  it("computes valid finite coordinates in both LR and TB layout directions", () => {
    const projection = projectWorkflowToGraph(SAMPLE_WORKFLOW);
    const lr = layoutGraph(projection, "left-to-right");
    const tb = layoutGraph(projection, "top-to-bottom");

    for (const node of projection.nodes) {
      const posLr = lr.nodesById[node.id];
      const posTb = tb.nodesById[node.id];
      expect(posLr).toBeDefined();
      expect(posTb).toBeDefined();
      expect(Number.isFinite(posLr.x)).toBe(true);
      expect(Number.isFinite(posLr.y)).toBe(true);
      expect(Number.isFinite(posTb.x)).toBe(true);
      expect(Number.isFinite(posTb.y)).toBe(true);
    }

    // In LR layout, downstream victory_end sits strictly to the right of opening.
    expect(lr.nodesById.victory_end.x).toBeGreaterThan(lr.nodesById.opening.x);
    // In TB layout, downstream victory_end sits strictly below opening.
    expect(tb.nodesById.victory_end.y).toBeGreaterThan(tb.nodesById.opening.y);
  });

  it("applies runtime overlay immutably without mutating workflow or base nodes", () => {
    const base = createFlowElements(
      SAMPLE_WORKFLOW,
      "left-to-right",
      INITIAL_RUNTIME_STATE,
      () => undefined
    );
    const overlaid = applyRuntimeOverlay(base.nodes, base.edges, {
      status: "running",
      activeStateId: "opening",
      activeActionId: "init_battle",
      activeEdgeId: "opening:condition:0",
      pendingStateId: "burst_cycle",
      visitedStateIds: ["opening"],
    });

    expect(base.nodes.find((n) => n.id === "opening")?.data.runtimeRole).toBe("idle");
    expect(overlaid.nodes.find((n) => n.id === "opening")?.data.runtimeRole).toBe("active");
    expect(overlaid.nodes.find((n) => n.id === "opening")?.data.activeActionId).toBe(
      "init_battle"
    );
    expect(overlaid.nodes.find((n) => n.id === "burst_cycle")?.data.runtimeRole).toBe(
      "pending"
    );
    expect(
      overlaid.edges.find((e) => e.id === "opening:condition:0")?.data?.isActive
    ).toBe(true);
    expect(overlaid.edges.find((e) => e.id === "opening:default:0")?.data?.isActive).toBe(
      false
    );
  });

  it("parses real BAAS_Cpp root-level axis JSON losslessly and reports broken references", () => {
    const valid = parseAxisJsonToViewModel(SAMPLE_WORKFLOW_JSON, "hovercraft");
    expect(valid.ok).toBe(true);
    expect(valid.workflow?.rawJsonText).toBe(SAMPLE_WORKFLOW_JSON);
    expect(valid.workflow?.formation?.front).toEqual(["Kayoko", "Koharu", "Mika", "Eimi"]);
    expect(valid.workflow?.formation?.back).toEqual(["Himari", "Fuuka (New Year)"]);

    const brokenJson = JSON.stringify({
      battle_type: "normal",
      formation: { front: ["Mika"], slot_count: 3, all_appeared_skills: ["Mika"] },
      start_state: "s1",
      states: {
        s1: {
          action: "missing_act",
          transitions: [{ condition: "missing_cond", next: "missing_state" }],
        },
        orphan_state: {},
      },
      actions: {},
      conditions: {},
    });
    const broken = parseAxisJsonToViewModel(brokenJson, "broken");
    expect(broken.ok).toBe(false);
    expect(broken.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining(["REFERENCE_NOT_FOUND", "UNREACHABLE_STATE"])
    );
  });
});
