import AutoFightWasmWorker from "./autoFightWasm.worker?worker";
import {
  invokeContractCAbi,
  type BaasAfwWasmModule,
  type ContextualFieldDescriptor,
  type ContextualSchemaResult,
  type ContextualTargetRef,
  type DomainDiffEntry,
  type TypedDomainOperation,
  type WasmApplyOperationsResult,
  type WasmCheckDiagnostic,
  type WasmContractInfo,
  type WasmDiffWorkflowResult,
  type WasmParseWorkflowResult,
  type WasmRpcResult,
  type WasmWorkerAction,
  type WasmWorkerRequest,
  type WasmWorkerResponse,
} from "./wasmTypes";

const DEFAULT_RPC_TIMEOUT_MS = 5000;

export interface WasmTransportOverride {
  invoke(
    action: WasmWorkerAction,
    payload: Readonly<Record<string, unknown>>
  ): Promise<WasmRpcResult<unknown>>;
}

interface PendingCall {
  resolve: (result: WasmRpcResult<unknown>) => void;
  timer: ReturnType<typeof setTimeout>;
}

let activeWorker: Worker | null = null;
let nextRequestId = 1;
const pendingCalls = new Map<number, PendingCall>();
let testOverride: WasmTransportOverride | BaasAfwWasmModule | "unavailable" | null = null;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unwrapEnvelope(raw: unknown): Record<string, unknown> {
  if (!isPlainRecord(raw)) return {};
  if (isPlainRecord(raw.data)) return raw.data;
  return raw;
}

function parseDiagnosticsArray(raw: unknown): readonly WasmCheckDiagnostic[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isPlainRecord).map((item) => ({
    severity: typeof item.severity === "string" ? item.severity : "error",
    code: typeof item.code === "string" ? item.code : "VALIDATION_ERROR",
    path: typeof item.path === "string" ? item.path : "/",
    message: typeof item.message === "string" ? item.message : "",
    rule_id: typeof item.rule_id === "string" ? item.rule_id : undefined,
    related_paths: Array.isArray(item.related_paths)
      ? item.related_paths.filter((p): p is string => typeof p === "string")
      : undefined,
    byte_offset:
      typeof item.byte_offset === "number" || item.byte_offset === null
        ? item.byte_offset
        : undefined,
  }));
}

function parseCombinedDiagnostics(obj: Record<string, unknown>): readonly WasmCheckDiagnostic[] {
  if (Array.isArray(obj.diagnostics)) {
    return parseDiagnosticsArray(obj.diagnostics);
  }
  const errors = parseDiagnosticsArray(obj.errors);
  const warnings = parseDiagnosticsArray(obj.warnings);
  return [...errors, ...warnings];
}

function parseDiffArray(raw: unknown): readonly DomainDiffEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isPlainRecord).map((entry) => ({
    element_kind: typeof entry.element_kind === "string" ? entry.element_kind : "workflow",
    element_id: typeof entry.element_id === "string" ? entry.element_id : "",
    change_kind: typeof entry.change_kind === "string" ? entry.change_kind : "modified",
    field: typeof entry.field === "string" ? entry.field : undefined,
    before_digest:
      typeof entry.before_digest === "string" ? entry.before_digest : undefined,
    after_digest: typeof entry.after_digest === "string" ? entry.after_digest : undefined,
    before: entry.before,
    after: entry.after,
  }));
}

function extractEnumList(propSchema: unknown): readonly string[] {
  if (!isPlainRecord(propSchema)) return [];
  if (Array.isArray(propSchema.enum)) {
    return propSchema.enum.filter((v): v is string => typeof v === "string");
  }
  return [];
}

/**
 * Extracts flat contextual form field descriptors and symbol choices from BAAS_Cpp's
 * JSON Schema 2020-12 payload (`SchemaService.cpp:build_contextual_schema`).
 */
function extractContextualFieldsFromJsonSchema(jsonSchema: Record<string, unknown>): {
  readonly fields: readonly ContextualFieldDescriptor[];
  readonly stateNames: readonly string[];
  readonly actionNames: readonly string[];
  readonly conditionNames: readonly string[];
  readonly skillNames: readonly string[];
} {
  const properties = isPlainRecord(jsonSchema.properties) ? jsonSchema.properties : {};
  const requiredSet = new Set(
    Array.isArray(jsonSchema.required)
      ? jsonSchema.required.filter((r): r is string => typeof r === "string")
      : []
  );

  const fields: ContextualFieldDescriptor[] = [];
  let stateNames: readonly string[] = [];
  let actionNames: readonly string[] = [];
  let conditionNames: readonly string[] = [];
  let skillNames: readonly string[] = [];

  for (const [propName, propRaw] of Object.entries(properties)) {
    if (!isPlainRecord(propRaw)) continue;
    // Skip immutable type discriminators (`{"const": "skill"}` / `{"const": "cost"}`).
    if ("const" in propRaw) continue;

    const enumVals = extractEnumList(propRaw);
    if (propName === "start_state" || propName === "default_transition") {
      if (enumVals.length > 0) stateNames = enumVals;
    } else if (propName === "action") {
      if (enumVals.length > 0) actionNames = enumVals;
    } else if (propName === "skill_n" || propName === "name") {
      if (enumVals.length > 0) skillNames = enumVals;
    } else if (propName === "and" || propName === "or") {
      if (isPlainRecord(propRaw.items)) {
        const itemEnums = extractEnumList(propRaw.items);
        if (itemEnums.length > 0) conditionNames = itemEnums;
      }
    } else if (
      propName === "transitions" &&
      isPlainRecord(propRaw.items) &&
      isPlainRecord(propRaw.items.properties)
    ) {
      const trProps = propRaw.items.properties;
      const condEnums = extractEnumList(trProps.condition);
      const nextEnums = extractEnumList(trProps.next);
      if (condEnums.length > 0) conditionNames = condEnums;
      if (nextEnums.length > 0) stateNames = nextEnums;
    }

    const schemaType = typeof propRaw.type === "string" ? propRaw.type : "";
    if (enumVals.length > 0) {
      fields.push({
        name: propName,
        value_type: "enum",
        required: requiredSet.has(propName),
        enum_values: enumVals,
      });
    } else if (schemaType === "integer") {
      fields.push({
        name: propName,
        value_type: "integer",
        required: requiredSet.has(propName),
        min: typeof propRaw.minimum === "number" ? propRaw.minimum : undefined,
        max: typeof propRaw.maximum === "number" ? propRaw.maximum : undefined,
      });
    } else if (schemaType === "number") {
      fields.push({
        name: propName,
        value_type: "number",
        required: requiredSet.has(propName),
        min: typeof propRaw.minimum === "number" ? propRaw.minimum : undefined,
        max: typeof propRaw.maximum === "number" ? propRaw.maximum : undefined,
      });
    } else if (schemaType === "boolean") {
      fields.push({
        name: propName,
        value_type: "boolean",
        required: requiredSet.has(propName),
      });
    } else if (schemaType === "string") {
      fields.push({
        name: propName,
        value_type: "string",
        required: requiredSet.has(propName),
      });
    } else if (
      schemaType === "array" &&
      isPlainRecord(propRaw.items) &&
      propRaw.items.type === "string"
    ) {
      fields.push({
        name: propName,
        value_type: "string_array",
        required: requiredSet.has(propName),
      });
    }
  }

  return { fields, stateNames, actionNames, conditionNames, skillNames };
}

function terminateActiveWorker(reasonMessage: string): void {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }
  for (const [id, pending] of pendingCalls.entries()) {
    clearTimeout(pending.timer);
    pendingCalls.delete(id);
    pending.resolve({
      status: "error",
      code: "WASM_WORKER_TERMINATED",
      message: reasonMessage,
    });
  }
}

function getOrCreateWorker(): Worker | null {
  if (activeWorker) return activeWorker;
  if (typeof Worker === "undefined") return null;
  try {
    const worker = new AutoFightWasmWorker();
    worker.addEventListener("message", (event: MessageEvent<WasmWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== "number") return;
      const pending = pendingCalls.get(msg.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingCalls.delete(msg.id);
      pending.resolve(msg.result);
    });
    worker.addEventListener("error", (event) => {
      terminateActiveWorker(event.message || "Unhandled WASM worker error");
    });
    activeWorker = worker;
    return worker;
  } catch {
    return null;
  }
}

async function sendRpc(
  action: WasmWorkerAction,
  payload: Readonly<Record<string, unknown>>,
  timeoutMs = DEFAULT_RPC_TIMEOUT_MS
): Promise<WasmRpcResult<unknown>> {
  if (testOverride === "unavailable") {
    return {
      status: "unavailable",
      code: "WASM_UNAVAILABLE",
      message: "WASM explicitly marked unavailable",
    };
  }

  if (testOverride !== null) {
    if ("invoke" in testOverride && typeof testOverride.invoke === "function") {
      return testOverride.invoke(action, payload);
    }
    const mod = testOverride as BaasAfwWasmModule;
    try {
      const raw = invokeContractCAbi(mod, { op: action, ...payload });
      if (isPlainRecord(raw) && raw.ok === false) {
        const nestedErr = isPlainRecord(raw.error) ? raw.error : undefined;
        return {
          status: "error",
          code:
            (nestedErr && typeof nestedErr.code === "string" && nestedErr.code) ||
            (typeof raw.code === "string" ? raw.code : "WASM_INVOCATION_FAILED"),
          message:
            (nestedErr && typeof nestedErr.message === "string" && nestedErr.message) ||
            (typeof raw.message === "string" ? raw.message : "Invocation failed"),
        };
      }
      return { status: "ok", data: raw };
    } catch (error) {
      return {
        status: "error",
        code: "WASM_RUNTIME_EXCEPTION",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const worker = getOrCreateWorker();
  if (!worker) {
    return {
      status: "unavailable",
      code: "WASM_UNAVAILABLE",
      message: "Web Worker unavailable in current runtime",
    };
  }

  return new Promise<WasmRpcResult<unknown>>((resolve) => {
    const id = nextRequestId;
    nextRequestId += 1;

    const timer = setTimeout(() => {
      pendingCalls.delete(id);
      terminateActiveWorker(`WASM RPC "${action}" exceeded ${timeoutMs}ms watchdog`);
      resolve({
        status: "error",
        code: "WASM_TIMEOUT",
        message: `WASM RPC "${action}" timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    pendingCalls.set(id, { resolve, timer });
    const req: WasmWorkerRequest = { id, action, payload };
    worker.postMessage(req);
  });
}

/**
 * Injects an in-process Contract C Emscripten module, custom transport, or `"unavailable"`
 * sentinel for deterministic unit tests; pass `null` to restore normal Worker execution.
 */
export function configureWasmClientForTesting(
  override: WasmTransportOverride | BaasAfwWasmModule | "unavailable" | null
): void {
  testOverride = override;
  if (override === null && activeWorker) {
    terminateActiveWorker("Test override reset");
  }
}

export async function getContractInfo(): Promise<WasmRpcResult<WasmContractInfo>> {
  const res = await sendRpc("get_contract_info", {});
  if (res.status !== "ok") return res;
  const obj = unwrapEnvelope(res.data);
  return {
    status: "ok",
    data: {
      baas_cpp_commit: typeof obj.baas_cpp_commit === "string" ? obj.baas_cpp_commit : "",
      resource_identity:
        typeof obj.resource_identity === "string" ? obj.resource_identity : "",
      protocol_version:
        typeof obj.protocol_version === "number" ? obj.protocol_version : undefined,
      contract_identity:
        typeof obj.contract_identity === "string" ? obj.contract_identity : undefined,
      abi_version: typeof obj.abi_version === "number" ? obj.abi_version : undefined,
      dirty: typeof obj.dirty === "boolean" ? obj.dirty : undefined,
      supported_operations: Array.isArray(obj.supported_operations)
        ? obj.supported_operations.filter((op): op is string => typeof op === "string")
        : undefined,
    },
  };
}

export async function parseWorkflow(input: {
  readonly rawJson: string;
  readonly server?: string;
  readonly language?: string;
}): Promise<WasmRpcResult<WasmParseWorkflowResult>> {
  const res = await sendRpc("parse_workflow", {
    raw_json: input.rawJson,
    server: input.server ?? "CN",
    language: input.language ?? "zh-cn",
  });
  if (res.status !== "ok") return res;
  const obj = unwrapEnvelope(res.data);
  const diagnostics = parseCombinedDiagnostics(obj);
  const hasErrors =
    typeof obj.has_errors === "boolean"
      ? obj.has_errors
      : diagnostics.some((d) => d.severity.toLowerCase() === "error");
  const rawSummary = isPlainRecord(obj.extracted_summary) ? obj.extracted_summary : undefined;
  return {
    status: "ok",
    data: {
      baas_cpp_commit: typeof obj.baas_cpp_commit === "string" ? obj.baas_cpp_commit : "",
      resource_identity:
        typeof obj.resource_identity === "string" ? obj.resource_identity : "",
      sha256: typeof obj.sha256 === "string" ? obj.sha256 : undefined,
      has_errors: hasErrors,
      diagnostics,
      extracted_summary: rawSummary
        ? {
            battle_type:
              typeof rawSummary.battle_type === "string" ? rawSummary.battle_type : "normal",
            yolo_model:
              typeof rawSummary.yolo_model === "string" ? rawSummary.yolo_model : "",
            state_count:
              typeof rawSummary.state_count === "number" ? rawSummary.state_count : 0,
            students: Array.isArray(rawSummary.students)
              ? rawSummary.students.filter((s): s is string => typeof s === "string")
              : [],
            front: Array.isArray(rawSummary.front)
              ? rawSummary.front.filter((s): s is string => typeof s === "string")
              : undefined,
            back: Array.isArray(rawSummary.back)
              ? rawSummary.back.filter((s): s is string => typeof s === "string")
              : undefined,
            all_appeared_skills: Array.isArray(rawSummary.all_appeared_skills)
              ? rawSummary.all_appeared_skills.filter((s): s is string => typeof s === "string")
              : undefined,
          }
        : undefined,
    },
  };
}

export async function getContextualSchema(input: {
  readonly rawJson: string;
  readonly target: ContextualTargetRef;
  readonly partialInput?: Readonly<Record<string, unknown>>;
  readonly server?: string;
  readonly language?: string;
}): Promise<WasmRpcResult<ContextualSchemaResult>> {
  const wireTarget =
    input.target.kind === "action" && input.partialInput?.t
      ? "action_step"
      : input.target.kind;

  const res = await sendRpc("get_contextual_schema", {
    raw_json: input.rawJson,
    target: wireTarget,
    partial_input: input.partialInput,
    server: input.server ?? "CN",
    language: input.language ?? "zh-cn",
  });
  if (res.status !== "ok") return res;
  const obj = unwrapEnvelope(res.data);
  const rawSchemaObj = isPlainRecord(obj.schema)
    ? obj.schema
    : isPlainRecord(obj.json_schema)
      ? obj.json_schema
      : undefined;

  const derived = rawSchemaObj
    ? extractContextualFieldsFromJsonSchema(rawSchemaObj)
    : {
        fields: [] as readonly ContextualFieldDescriptor[],
        stateNames: [] as readonly string[],
        actionNames: [] as readonly string[],
        conditionNames: [] as readonly string[],
        skillNames: [] as readonly string[],
      };

  const explicitFields = Array.isArray(obj.fields)
    ? obj.fields.filter(isPlainRecord).map((f) => ({
        name: typeof f.name === "string" ? f.name : "",
        value_type: (typeof f.value_type === "string" ? f.value_type : "string") as
          | "string"
          | "integer"
          | "number"
          | "boolean"
          | "enum"
          | "string_array",
        required: typeof f.required === "boolean" ? f.required : undefined,
        enum_values: Array.isArray(f.enum_values)
          ? f.enum_values.filter((v): v is string => typeof v === "string")
          : undefined,
        min: typeof f.min === "number" ? f.min : undefined,
        max: typeof f.max === "number" ? f.max : undefined,
      }))
    : [];

  const mergedFields =
    explicitFields.length > 0 ? explicitFields.filter((f) => f.name.length > 0) : derived.fields;

  return {
    status: "ok",
    data: {
      baas_cpp_commit:
        typeof obj.baas_cpp_commit === "string" ? obj.baas_cpp_commit : undefined,
      resource_identity:
        typeof obj.resource_identity === "string" ? obj.resource_identity : undefined,
      target: input.target,
      concrete_type: typeof obj.concrete_type === "string" ? obj.concrete_type : undefined,
      allowed_operations: Array.isArray(obj.allowed_operations)
        ? obj.allowed_operations.filter((op): op is string => typeof op === "string")
        : [],
      state_names: Array.isArray(obj.state_names)
        ? obj.state_names.filter((s): s is string => typeof s === "string")
        : derived.stateNames,
      action_names: Array.isArray(obj.action_names)
        ? obj.action_names.filter((s): s is string => typeof s === "string")
        : derived.actionNames,
      condition_names: Array.isArray(obj.condition_names)
        ? obj.condition_names.filter((s): s is string => typeof s === "string")
        : derived.conditionNames,
      skill_names: Array.isArray(obj.skill_names)
        ? obj.skill_names.filter((s): s is string => typeof s === "string")
        : derived.skillNames,
      yolo_classes: Array.isArray(obj.yolo_classes)
        ? obj.yolo_classes.filter((s): s is string => typeof s === "string")
        : undefined,
      fields: mergedFields,
      json_schema: rawSchemaObj,
    },
  };
}

export async function applyOperations(input: {
  readonly rawJson: string;
  readonly operations: readonly TypedDomainOperation[];
  readonly server?: string;
  readonly language?: string;
}): Promise<WasmRpcResult<WasmApplyOperationsResult>> {
  const res = await sendRpc("apply_operations", {
    raw_json: input.rawJson,
    operations: input.operations,
    server: input.server ?? "CN",
    language: input.language ?? "zh-cn",
  });
  if (res.status !== "ok") return res;
  const obj = unwrapEnvelope(res.data);
  const applied = Boolean(obj.applied);
  const nextRaw =
    typeof obj.raw_json === "string"
      ? obj.raw_json
      : typeof obj.canonical_json === "string"
        ? obj.canonical_json
        : undefined;
  return {
    status: "ok",
    data: {
      applied,
      raw_json: nextRaw,
      sha256: typeof obj.sha256 === "string" ? obj.sha256 : undefined,
      diagnostics: parseCombinedDiagnostics(obj),
      diff: parseDiffArray(obj.domain_diff ?? obj.diff),
    },
  };
}

export async function diffWorkflow(input: {
  readonly beforeJson: string;
  readonly afterJson: string;
}): Promise<WasmRpcResult<WasmDiffWorkflowResult>> {
  const res = await sendRpc("diff_workflow", {
    before_json: input.beforeJson,
    after_json: input.afterJson,
  });
  if (res.status !== "ok") return res;
  const obj = unwrapEnvelope(res.data);
  const diff = parseDiffArray(obj.domain_diff ?? obj.diff ?? obj.entries);
  return {
    status: "ok",
    data: {
      diff,
      identical: typeof obj.identical === "boolean" ? obj.identical : diff.length === 0,
    },
  };
}
