export type TransitionKind = "condition" | "default" | "action-fail";

export type LayoutDirection = "left-to-right" | "top-to-bottom";

export type DiagnosticSeverity = "error" | "warning";

export interface WorkflowDiagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly ruleId: string;
  readonly path: string;
  readonly message: string;
  readonly relatedPaths?: readonly string[];
}

export interface ActionStepViewModel {
  readonly type: string;
  readonly summary: string;
  readonly raw: Readonly<Record<string, unknown>>;
}

export interface ActionViewModel {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly steps: readonly ActionStepViewModel[];
  readonly raw: Readonly<unknown>;
}

export interface ConditionViewModel {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly type: string;
  readonly expression: string;
  readonly timeout?: number;
  readonly andRefs: readonly string[];
  readonly orRefs: readonly string[];
  readonly raw: Readonly<unknown>;
}

export interface ConditionTransitionViewModel {
  readonly conditionId: string;
  readonly nextStateId: string;
}

export interface StateViewModel {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly actionId?: string;
  readonly actionFailTransition?: string;
  readonly transitions: readonly ConditionTransitionViewModel[];
  readonly defaultTransition?: string;
  readonly raw: Readonly<unknown>;
}

export interface FormationViewModel {
  readonly front: readonly string[];
  readonly back: readonly string[];
  readonly slotCount: number;
  readonly allAppearedSkills: readonly string[];
}

export interface YoloSettingViewModel {
  readonly model: string;
  readonly nmsType: string;
  readonly updateInterval: number;
}

export interface RecognitionViewModel {
  readonly ocrModelName?: string;
  readonly region?: readonly number[];
  readonly currentRegion?: readonly number[];
  readonly maxRegion?: readonly number[];
  readonly timeFormat?: number;
}

export interface WorkflowViewModel {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly videoLink?: string;
  readonly battleType: string;
  readonly startStateId: string;
  readonly formation?: FormationViewModel;
  readonly yoloSetting?: YoloSettingViewModel;
  readonly bossHealth?: RecognitionViewModel;
  readonly battleTime?: RecognitionViewModel;
  readonly states: Readonly<Record<string, StateViewModel>>;
  readonly actions: Readonly<Record<string, ActionViewModel>>;
  readonly conditions: Readonly<Record<string, ConditionViewModel>>;
  readonly diagnostics: readonly WorkflowDiagnostic[];
  readonly rawJsonText: string;
  readonly sourceJson: Readonly<unknown>;
}

export interface WorkflowParseOutcome {
  readonly ok: boolean;
  readonly workflow: WorkflowViewModel | null;
  readonly diagnostics: readonly WorkflowDiagnostic[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asNumberTuple(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const nums = value.map((item) =>
    typeof item === "boolean" ? (item ? 1 : 0) : typeof item === "number" ? Math.trunc(item) : NaN
  );
  return nums.every(Number.isFinite) ? nums : undefined;
}

function escapePointerToken(token: string): string {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

function childPointer(parent: string, key: string | number): string {
  return `${parent}/${escapePointerToken(String(key))}`;
}

function summarizeActionStep(raw: Record<string, unknown>): ActionStepViewModel {
  const type = asString(raw.t) ?? asString(raw.type) ?? "unknown";
  const note = asString(raw.desc) ?? "";
  let detail = type;

  if (type === "acc") {
    detail = `acc -> ${asString(raw.op) ?? "?"}x`;
  } else if (type === "auto") {
    detail = `auto -> ${asString(raw.op) ?? "?"}`;
  } else if (type === "restart") {
    detail = "restart";
  } else if (type === "skip_animation") {
    const timeout = asNumber(raw.timeout) ?? 3;
    detail = `skip_animation (${timeout}s)`;
  } else if (type === "skill") {
    const op = asString(raw.op) ?? "auto";
    const skillName = asString(raw.skill_n);
    const relIdx = asNumber(raw.l_rel_idx);
    const target = isPlainRecord(raw.target) ? raw.target : undefined;
    const targetOp = target ? asString(target.op) : undefined;
    let targetSummary = "";
    if (targetOp === "fixed") {
      targetSummary = ` @ (${asNumber(target?.x) ?? 0}, ${asNumber(target?.y) ?? 0})`;
    } else if (targetOp) {
      const objs = asStringArray(target?.obj);
      targetSummary = objs.length > 0 ? ` -> [${objs.join(", ")}] (${targetOp})` : ` (${targetOp})`;
    }
    if (op === "name") {
      detail = `skill [${skillName ?? "?"}]${targetSummary}`;
    } else if (op === "l_rel_p") {
      detail = `skill slot#${relIdx ?? 0}${targetSummary}`;
    } else {
      detail = "skill (auto)";
    }
  }

  return {
    type,
    summary: note ? `${detail} — ${note}` : detail,
    raw,
  };
}

function summarizeConditionExpression(type: string, raw: Record<string, unknown>): string {
  const op = asString(raw.op);
  if (type === "and_combined") {
    const refs = asStringArray(raw.and);
    return refs.length > 0 ? refs.join(" && ") : "and([])";
  }
  if (type === "or_combined") {
    const refs = asStringArray(raw.or);
    return refs.length > 0 ? refs.join(" || ") : "or([])";
  }
  if (type === "skill_name") {
    const skillName = asString(raw.name) ?? "?";
    const pos = asNumber(raw.p);
    return pos !== undefined ? `${op ?? "at"}(${skillName}, slot=${pos})` : `${op ?? "appear"}(${skillName})`;
  }
  if (type === "cost" || type === "boss_health" || type === "battle_time") {
    if (Array.isArray(raw.range) && raw.range.length === 2) {
      return `${type}.${op ?? "in_range"} [${String(raw.range[0])}, ${String(raw.range[1])}]`;
    }
    if (raw.value !== undefined) {
      return `${type}.${op ?? "op"} ${String(raw.value)}`;
    }
    return `${type}.${op ?? "?"}`;
  }
  return asString(raw.expression) ?? type;
}

function parseRecognition(raw: unknown): RecognitionViewModel | undefined {
  if (!isPlainRecord(raw)) return undefined;
  return {
    ocrModelName: asString(raw.ocr_model_name),
    region: asNumberTuple(raw.ocr_region),
    currentRegion: asNumberTuple(raw.current_ocr_region),
    maxRegion: asNumberTuple(raw.max_ocr_region),
    timeFormat: asNumber(raw.time_format),
  };
}

/**
 * Parses a raw BAAS_Cpp axis JSON string into an immutable WorkflowViewModel without
 * mutating or re-serializing the original JSON bytes, while collecting structural and
 * cross-reference diagnostics aligned with BAAS_Cpp WorkflowParser rules.
 */
export function parseAxisJsonToViewModel(
  rawJsonText: string,
  workflowId = "local-workflow",
  fallbackName?: string,
  externalDiagnostics?: readonly WorkflowDiagnostic[]
): WorkflowParseOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      workflow: null,
      diagnostics: [
        {
          severity: "error",
          code: "JSON_PARSE_ERROR",
          ruleId: "workflow.json",
          path: "",
          message,
        },
      ],
    };
  }

  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      workflow: null,
      diagnostics: [
        {
          severity: "error",
          code: "OBJECT_KIND",
          ruleId: "workflow.root",
          path: "",
          message: "Workflow root must be a JSON object.",
        },
      ],
    };
  }

  const diagnostics: WorkflowDiagnostic[] = [];

  const battleType = asString(parsed.battle_type) ?? "normal";
  if (battleType !== "normal" && battleType !== "infinite_assault") {
    diagnostics.push({
      severity: "error",
      code: "FIELD_ENUM",
      ruleId: "workflow.battle_type",
      path: "/battle_type",
      message: `Unsupported battle_type "${battleType}". Expected "normal" or "infinite_assault".`,
    });
  }

  let formation: FormationViewModel | undefined;
  if (!isPlainRecord(parsed.formation)) {
    diagnostics.push({
      severity: "warning",
      code: "MISSING_FORMATION",
      ruleId: "workflow.formation",
      path: "/formation",
      message: "Top-level formation block is missing.",
    });
  } else {
    formation = {
      front: asStringArray(parsed.formation.front),
      back: asStringArray(parsed.formation.back),
      slotCount: asNumber(parsed.formation.slot_count) ?? 3,
      allAppearedSkills: asStringArray(parsed.formation.all_appeared_skills),
    };
  }

  let yoloSetting: YoloSettingViewModel | undefined;
  if (isPlainRecord(parsed.yolo_setting)) {
    yoloSetting = {
      model: asString(parsed.yolo_setting.model) ?? "best.onnx",
      nmsType: asString(parsed.yolo_setting.nms_type) ?? "group",
      updateInterval: asNumber(parsed.yolo_setting.update_interval) ?? 100,
    };
  }

  const actions: Record<string, ActionViewModel> = {};
  if (!isPlainRecord(parsed.actions)) {
    diagnostics.push({
      severity: "error",
      code: "MISSING_FIELD",
      ruleId: "workflow.actions",
      path: "/actions",
      message: "Required object field /actions is missing.",
    });
  } else {
    for (const [actionId, rawAction] of Object.entries(parsed.actions)) {
      const path = childPointer("/actions", actionId);
      if (!Array.isArray(rawAction)) {
        diagnostics.push({
          severity: "error",
          code: "FIELD_KIND",
          ruleId: "workflow.actions",
          path,
          message: "Named action must be an array of steps.",
        });
        continue;
      }
      const steps: ActionStepViewModel[] = [];
      rawAction.forEach((rawStep, idx) => {
        if (!isPlainRecord(rawStep)) {
          diagnostics.push({
            severity: "error",
            code: "FIELD_KIND",
            ruleId: "action.step",
            path: childPointer(path, idx),
            message: "Action step must be an object.",
          });
          return;
        }
        steps.push(summarizeActionStep(rawStep));
      });
      actions[actionId] = {
        id: actionId,
        name: actionId,
        summary: steps.map((step) => step.summary).join(" -> "),
        steps,
        raw: rawAction,
      };
    }
  }

  const conditions: Record<string, ConditionViewModel> = {};
  if (!isPlainRecord(parsed.conditions)) {
    diagnostics.push({
      severity: "error",
      code: "MISSING_FIELD",
      ruleId: "workflow.conditions",
      path: "/conditions",
      message: "Required object field /conditions is missing.",
    });
  } else {
    for (const [condId, rawCond] of Object.entries(parsed.conditions)) {
      const path = childPointer("/conditions", condId);
      if (!isPlainRecord(rawCond)) {
        diagnostics.push({
          severity: "error",
          code: "FIELD_KIND",
          ruleId: "workflow.conditions",
          path,
          message: "Named condition must be an object.",
        });
        continue;
      }
      const type = asString(rawCond.type) ?? "unknown";
      const expression = summarizeConditionExpression(type, rawCond);
      const summary = asString(rawCond.desc) ?? expression;
      conditions[condId] = {
        id: condId,
        name: condId,
        summary,
        type,
        expression,
        timeout: asNumber(rawCond.timeout),
        andRefs: asStringArray(rawCond.and),
        orRefs: asStringArray(rawCond.or),
        raw: rawCond,
      };
    }
  }

  // Validate condition sub-references.
  for (const cond of Object.values(conditions)) {
    cond.andRefs.forEach((ref, idx) => {
      if (!(ref in conditions)) {
        diagnostics.push({
          severity: "error",
          code: "REFERENCE_NOT_FOUND",
          ruleId: "condition.reference",
          path: childPointer(childPointer(childPointer("/conditions", cond.id), "and"), idx),
          message: `Referenced condition "${ref}" is not defined.`,
        });
      }
    });
    cond.orRefs.forEach((ref, idx) => {
      if (!(ref in conditions)) {
        diagnostics.push({
          severity: "error",
          code: "REFERENCE_NOT_FOUND",
          ruleId: "condition.reference",
          path: childPointer(childPointer(childPointer("/conditions", cond.id), "or"), idx),
          message: `Referenced condition "${ref}" is not defined.`,
        });
      }
    });
  }

  const states: Record<string, StateViewModel> = {};
  const rawStates = isPlainRecord(parsed.states) ? parsed.states : undefined;
  if (!rawStates) {
    diagnostics.push({
      severity: "error",
      code: "MISSING_FIELD",
      ruleId: "workflow.states",
      path: "/states",
      message: "Required object field /states is missing.",
    });
  } else {
    for (const [stateId, rawState] of Object.entries(rawStates)) {
      const statePath = childPointer("/states", stateId);
      if (!isPlainRecord(rawState)) {
        diagnostics.push({
          severity: "error",
          code: "FIELD_KIND",
          ruleId: "workflow.states",
          path: statePath,
          message: "Named state must be an object.",
        });
        continue;
      }
      const actionId = asString(rawState.action);
      const defaultTransition = asString(rawState.default_transition);
      const actionFailTransition = asString(rawState.action_fail_transition);
      const transitions: ConditionTransitionViewModel[] = [];

      if (Array.isArray(rawState.transitions)) {
        rawState.transitions.forEach((rawTr, idx) => {
          const trPath = childPointer(childPointer(statePath, "transitions"), idx);
          if (!isPlainRecord(rawTr)) {
            diagnostics.push({
              severity: "error",
              code: "FIELD_KIND",
              ruleId: "state.transition",
              path: trPath,
              message: "State transition entry must be an object.",
            });
            return;
          }
          const conditionId = asString(rawTr.condition);
          const nextStateId = asString(rawTr.next);
          if (!conditionId || !nextStateId) {
            diagnostics.push({
              severity: "error",
              code: "MISSING_FIELD",
              ruleId: "state.transition",
              path: trPath,
              message: "Transition requires string fields condition and next.",
            });
            return;
          }
          transitions.push({ conditionId, nextStateId });
        });
      }

      states[stateId] = {
        id: stateId,
        name: stateId,
        summary: asString(rawState.desc) ?? "",
        actionId,
        actionFailTransition,
        transitions,
        defaultTransition,
        raw: rawState,
      };
    }
  }

  const startStateId = asString(parsed.start_state) ?? "";
  if (!startStateId) {
    diagnostics.push({
      severity: "error",
      code: "MISSING_FIELD",
      ruleId: "workflow.start_state",
      path: "/start_state",
      message: "Required string field /start_state is missing.",
    });
  } else if (rawStates && !(startStateId in states)) {
    diagnostics.push({
      severity: "error",
      code: "REFERENCE_NOT_FOUND",
      ruleId: "workflow.reference",
      path: "/start_state",
      message: `Start state "${startStateId}" is not defined in /states.`,
    });
  }

  // Validate state references & reachability from start_state.
  for (const st of Object.values(states)) {
    const statePath = childPointer("/states", st.id);
    if (st.actionId !== undefined && !(st.actionId in actions)) {
      diagnostics.push({
        severity: "error",
        code: "REFERENCE_NOT_FOUND",
        ruleId: "workflow.reference",
        path: childPointer(statePath, "action"),
        message: `Referenced action "${st.actionId}" is not defined in /actions.`,
      });
    }
    st.transitions.forEach((tr, idx) => {
      const trPath = childPointer(childPointer(statePath, "transitions"), idx);
      if (!(tr.conditionId in conditions)) {
        diagnostics.push({
          severity: "error",
          code: "REFERENCE_NOT_FOUND",
          ruleId: "workflow.reference",
          path: childPointer(trPath, "condition"),
          message: `Referenced condition "${tr.conditionId}" is not defined in /conditions.`,
        });
      }
      if (!(tr.nextStateId in states)) {
        diagnostics.push({
          severity: "error",
          code: "REFERENCE_NOT_FOUND",
          ruleId: "workflow.reference",
          path: childPointer(trPath, "next"),
          message: `Target state "${tr.nextStateId}" is not defined in /states.`,
        });
      }
    });
    if (st.defaultTransition !== undefined && !(st.defaultTransition in states)) {
      diagnostics.push({
        severity: "error",
        code: "REFERENCE_NOT_FOUND",
        ruleId: "workflow.reference",
        path: childPointer(statePath, "default_transition"),
        message: `Default transition target "${st.defaultTransition}" is not defined in /states.`,
      });
    }
    if (st.actionFailTransition !== undefined && !(st.actionFailTransition in states)) {
      diagnostics.push({
        severity: "error",
        code: "REFERENCE_NOT_FOUND",
        ruleId: "workflow.reference",
        path: childPointer(statePath, "action_fail_transition"),
        message: `Action-fail transition target "${st.actionFailTransition}" is not defined in /states.`,
      });
    }
  }

  if (startStateId && startStateId in states) {
    const reachable = new Set<string>();
    const queue = [startStateId];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      if (reachable.has(currentId)) continue;
      reachable.add(currentId);
      const st = states[currentId];
      if (!st) continue;
      const targets = [
        ...st.transitions.map((t) => t.nextStateId),
        ...(st.defaultTransition ? [st.defaultTransition] : []),
        ...(st.actionFailTransition ? [st.actionFailTransition] : []),
      ];
      for (const nextId of targets) {
        if (nextId in states && !reachable.has(nextId)) {
          queue.push(nextId);
        }
      }
    }
    for (const stateId of Object.keys(states)) {
      if (!reachable.has(stateId)) {
        diagnostics.push({
          severity: "warning",
          code: "UNREACHABLE_STATE",
          ruleId: "workflow.graph.reachability",
          path: childPointer("/states", stateId),
          message: `State "${stateId}" is unreachable from start_state "${startStateId}".`,
        });
      }
    }
  }

  const mergedDiagnostics = externalDiagnostics ?? diagnostics;
  const hasErrors = mergedDiagnostics.some((item) => item.severity === "error");

  const workflow: WorkflowViewModel = {
    id: workflowId,
    name: asString(parsed.name) ?? fallbackName ?? workflowId,
    summary: asString(parsed.desc) ?? asString(parsed.comment) ?? "",
    videoLink: asString(parsed.video_link),
    battleType,
    startStateId,
    formation,
    yoloSetting,
    bossHealth: parseRecognition(parsed.BossHealth),
    battleTime: parseRecognition(parsed.BattleTime),
    states,
    actions,
    conditions,
    diagnostics: mergedDiagnostics,
    rawJsonText,
    sourceJson: parsed,
  };

  return {
    ok: !hasErrors,
    workflow,
    diagnostics: mergedDiagnostics,
  };
}
