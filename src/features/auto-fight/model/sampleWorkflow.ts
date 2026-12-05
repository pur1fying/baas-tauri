import type { RuntimeEvent } from "@/features/auto-fight/graph/runtimeTypes";
import { parseAxisJsonToViewModel, type WorkflowViewModel } from "@/features/auto-fight/model/workflow";

export const SAMPLE_WORKFLOW_ID = "sample-raid-hovercraft-insane";

const SAMPLE_WORKFLOW_OBJECT = {
  name: "Hovercraft · Insane P1 Demo",
  desc: "Covers ordered condition transitions, default_transition, action_fail_transition, loop recovery, definite terminal states, and success-terminal escape.",
  battle_type: "normal",
  BossHealth: {
    current_ocr_region: [549, 45, 656, 60],
    max_ocr_region: [666, 45, 775, 60],
    ocr_region: [549, 45, 775, 60],
    ocr_model_name: "en-us",
  },
  yolo_setting: {
    model: "best.onnx",
    nms_type: "group",
    update_interval: 100,
  },
  formation: {
    front: ["Kayoko", "Koharu", "Mika", "Eimi"],
    back: ["Himari", "Fuuka (New Year)"],
    slot_count: 3,
    all_appeared_skills: ["Himari", "Kayoko", "Fuuka (New Year)", "Mika", "Koharu", "Eimi"],
  },
  start_state: "opening",
  states: {
    opening: {
      desc: "Initialize speed/auto and check opening skill readiness.",
      action: "init_battle",
      action_fail_transition: "restart_loop",
      transitions: [{ condition: "cost_ready_6", next: "burst_cycle" }],
      default_transition: "wait_cost",
    },
    wait_cost: {
      desc: "Hold until cost reaches threshold or battle times out.",
      action: "hold_auto_off",
      transitions: [{ condition: "cost_ready_6", next: "burst_cycle" }],
      default_transition: "timeout_end",
    },
    burst_cycle: {
      desc: "Buff Mika with Fuuka (NY) + Himari and fire EX burst.",
      action: "mika_burst_combo",
      transitions: [{ condition: "boss_cleared", next: "victory_end" }],
      default_transition: "finisher_shot",
    },
    finisher_shot: {
      desc: "Success-terminal state: stops on success, restarts if skill cast fails.",
      action: "final_mika_ex",
      action_fail_transition: "restart_loop",
    },
    restart_loop: {
      desc: "Reset fight via pause menu and re-enter opening state.",
      action: "restart_battle",
      default_transition: "opening",
    },
    victory_end: {
      desc: "Definite terminal state when Boss HP reaches zero.",
    },
    timeout_end: {
      desc: "Definite terminal state when cost wait times out.",
    },
  },
  actions: {
    init_battle: [
      { t: "auto", op: "off", desc: "Disable in-game Auto" },
      { t: "acc", op: "3", desc: "Set 3x battle speed" },
    ],
    hold_auto_off: [{ t: "auto", op: "off", desc: "Keep manual skill control" }],
    mika_burst_combo: [
      {
        t: "skill",
        op: "name",
        skill_n: "Fuuka (New Year)",
        target: { op: "yolo_c_p", obj: ["Mika"] },
        check: { op: "C_decrease", value: 1.5, timeout: 3000 },
        desc: "Apply cost-halving buff to Mika",
      },
      {
        t: "skill",
        op: "name",
        skill_n: "Himari",
        target: { op: "yolo_c_p", obj: ["Mika"] },
        check: { op: "C_decrease", value: 2.5, timeout: 3000 },
        desc: "Apply ATK buff to Mika",
      },
      {
        t: "skill",
        op: "name",
        skill_n: "Mika",
        target: { op: "fixed", x: 740, y: 310 },
        check: { op: "C_decrease", value: 2.5, timeout: 4000 },
        desc: "Cast Mika EX on Boss",
      },
    ],
    final_mika_ex: [
      {
        t: "skill",
        op: "l_rel_p",
        l_rel_idx: 2,
        target: { op: "fixed", x: 740, y: 310 },
        check: { op: "C_decrease", value: 2.5, timeout: 3500 },
        desc: "Release last-slot finisher",
      },
    ],
    restart_battle: [{ t: "restart", desc: "Pause and restart current Raid attempt" }],
  },
  conditions: {
    cost_ready_6: {
      type: "cost",
      op: "over",
      value: 6.0,
      timeout: 12000,
      desc: "Skill cost >= 6.0",
    },
    boss_cleared: {
      type: "boss_health",
      op: "C_below",
      value: 1,
      timeout: 4000,
      desc: "Boss current HP <= 0",
    },
  },
};

export const SAMPLE_WORKFLOW_JSON = JSON.stringify(SAMPLE_WORKFLOW_OBJECT, null, 2);

export const SAMPLE_WORKFLOW: WorkflowViewModel = (() => {
  const outcome = parseAxisJsonToViewModel(SAMPLE_WORKFLOW_JSON, SAMPLE_WORKFLOW_ID);
  if (!outcome.workflow) {
    throw new Error("Built-in sample workflow failed validation");
  }
  return outcome.workflow;
})();

export interface SampleSimulationScenario {
  readonly id: "condition-path" | "default-path" | "action-fail-path";
  readonly events: readonly RuntimeEvent[];
}

export const SAMPLE_SIMULATION_SCENARIOS: readonly SampleSimulationScenario[] = [
  {
    id: "condition-path",
    events: [
      { type: "run-started", stateId: "opening" },
      { type: "action-started", stateId: "opening", actionId: "init_battle" },
      { type: "action-completed", stateId: "opening", actionId: "init_battle", success: true },
      {
        type: "transition-selected",
        edgeId: "opening:condition:0",
        from: "opening",
        to: "burst_cycle",
        kind: "condition",
      },
      { type: "state-entered", stateId: "burst_cycle" },
      { type: "action-started", stateId: "burst_cycle", actionId: "mika_burst_combo" },
      {
        type: "action-completed",
        stateId: "burst_cycle",
        actionId: "mika_burst_combo",
        success: true,
      },
      {
        type: "transition-selected",
        edgeId: "burst_cycle:condition:0",
        from: "burst_cycle",
        to: "victory_end",
        kind: "condition",
      },
      { type: "state-entered", stateId: "victory_end" },
      { type: "run-completed", stateId: "victory_end" },
    ],
  },
  {
    id: "default-path",
    events: [
      { type: "run-started", stateId: "opening" },
      {
        type: "transition-selected",
        edgeId: "opening:default:0",
        from: "opening",
        to: "wait_cost",
        kind: "default",
      },
      { type: "state-entered", stateId: "wait_cost" },
      {
        type: "transition-selected",
        edgeId: "wait_cost:default:0",
        from: "wait_cost",
        to: "timeout_end",
        kind: "default",
      },
      { type: "state-entered", stateId: "timeout_end" },
      { type: "run-completed", stateId: "timeout_end" },
    ],
  },
  {
    id: "action-fail-path",
    events: [
      { type: "run-started", stateId: "opening" },
      { type: "action-started", stateId: "opening", actionId: "init_battle" },
      { type: "action-completed", stateId: "opening", actionId: "init_battle", success: false },
      {
        type: "transition-selected",
        edgeId: "opening:action-fail:0",
        from: "opening",
        to: "restart_loop",
        kind: "action-fail",
      },
      { type: "state-entered", stateId: "restart_loop" },
      {
        type: "transition-selected",
        edgeId: "restart_loop:default:0",
        from: "restart_loop",
        to: "opening",
        kind: "default",
      },
      { type: "state-entered", stateId: "opening" },
      {
        type: "transition-selected",
        edgeId: "opening:condition:0",
        from: "opening",
        to: "burst_cycle",
        kind: "condition",
      },
      { type: "state-entered", stateId: "burst_cycle" },
      {
        type: "transition-selected",
        edgeId: "burst_cycle:default:0",
        from: "burst_cycle",
        to: "finisher_shot",
        kind: "default",
      },
      { type: "state-entered", stateId: "finisher_shot" },
      { type: "run-completed", stateId: "finisher_shot" },
    ],
  },
];
