/**
 * Contract C C-ABI and JSON RPC types for the portable BAAS_Cpp Auto-Fight Workflow WASM module.
 *
 * Cross-checked 1:1 against `apps/BAAS/wasm/baas_afw_wasm.cpp`,
 * `apps/BAAS/src/module/auto_fight/authoring/{AuthoringService,OperationCodec,DomainDiff}.cpp`,
 * and `apps/BAAS/src/module/auto_fight/workflow/SchemaService.cpp`.
 */

export interface BaasAfwWasmModule {
  _malloc(size: number): number;
  _free(ptr: number): void;
  _baas_afw_invoke(reqPtr: number, reqLen: number, outLenPtr: number): number;
  _baas_afw_free(resPtr: number): void;
  readonly HEAPU8: Uint8Array;
  readonly HEAPU32: Uint32Array;
}

export interface WasmContractInfo {
  readonly baas_cpp_commit: string;
  readonly resource_identity: string;
  readonly protocol_version?: number;
  readonly contract_identity?: string;
  readonly abi_version?: number;
  readonly dirty?: boolean;
  readonly server_languages?: Readonly<Record<string, readonly string[]>>;
  readonly supported_operations?: readonly string[];
}

export interface WasmCheckDiagnostic {
  readonly severity: "error" | "warning" | string;
  readonly code: string;
  readonly path: string;
  readonly message: string;
  readonly rule_id?: string;
  readonly related_paths?: readonly string[];
  readonly byte_offset?: number | null;
}

export interface WasmExtractedSummary {
  readonly battle_type: string;
  readonly yolo_model: string;
  readonly state_count: number;
  readonly students: readonly string[];
  readonly front?: readonly string[];
  readonly back?: readonly string[];
  readonly all_appeared_skills?: readonly string[];
}

export interface WasmParseWorkflowResult {
  readonly baas_cpp_commit: string;
  readonly resource_identity: string;
  readonly sha256?: string;
  readonly has_errors: boolean;
  readonly diagnostics: readonly WasmCheckDiagnostic[];
  readonly extracted_summary?: WasmExtractedSummary;
}

export type ContextualTargetKind =
  | "workflow"
  | "state"
  | "action"
  | "action_step"
  | "condition"
  | "transition";

export interface ContextualTargetRef {
  readonly kind: ContextualTargetKind;
  readonly id: string;
}

export interface ContextualFieldDescriptor {
  readonly name: string;
  readonly value_type: "string" | "integer" | "number" | "boolean" | "enum" | "string_array";
  readonly required?: boolean;
  readonly enum_values?: readonly string[];
  readonly min?: number;
  readonly max?: number;
}

export interface ContextualSchemaResult {
  readonly baas_cpp_commit?: string;
  readonly resource_identity?: string;
  readonly target: ContextualTargetRef;
  readonly concrete_type?: string;
  readonly allowed_operations: readonly string[];
  readonly state_names: readonly string[];
  readonly action_names: readonly string[];
  readonly condition_names: readonly string[];
  readonly skill_names: readonly string[];
  readonly yolo_classes?: readonly string[];
  readonly fields: readonly ContextualFieldDescriptor[];
  readonly json_schema?: Readonly<Record<string, unknown>>;
}

/**
 * Closed discriminated union of typed domain operations matching `OperationCodec.cpp` 1:1.
 * Arbitrary JSON Patch / JSON Pointer / dot-path mutations are strictly forbidden.
 */
export type TypedDomainOperation =
  | { readonly op: "set_start_state"; readonly state_name: string }
  | { readonly op: "set_battle_type"; readonly battle_type: string }
  | {
      readonly op: "create_state";
      readonly name: string;
      readonly desc?: string;
    }
  | { readonly op: "clone_state"; readonly source_name: string; readonly new_name: string }
  | { readonly op: "rename_state"; readonly old_name: string; readonly new_name: string }
  | { readonly op: "delete_state"; readonly name: string }
  | { readonly op: "set_state_desc"; readonly state_name: string; readonly desc: string }
  | { readonly op: "clear_state_desc"; readonly state_name: string }
  | {
      readonly op: "set_state_action";
      readonly state_name: string;
      readonly action_name: string;
    }
  | { readonly op: "clear_state_action"; readonly state_name: string }
  | {
      readonly op: "set_default_transition";
      readonly state_name: string;
      readonly target_state: string;
    }
  | { readonly op: "clear_default_transition"; readonly state_name: string }
  | {
      readonly op: "set_action_fail_transition";
      readonly state_name: string;
      readonly target_state: string;
    }
  | { readonly op: "clear_action_fail_transition"; readonly state_name: string }
  | {
      readonly op: "insert_condition_transition";
      readonly state_name: string;
      readonly condition_name: string;
      readonly target_state: string;
      readonly index?: number;
    }
  | {
      readonly op: "update_condition_transition";
      readonly state_name: string;
      readonly index: number;
      readonly condition_name?: string;
      readonly target_state?: string;
    }
  | {
      readonly op: "move_condition_transition";
      readonly state_name: string;
      readonly from_index: number;
      readonly to_index: number;
    }
  | {
      readonly op: "delete_condition_transition";
      readonly state_name: string;
      readonly index: number;
    }
  | {
      readonly op: "create_action";
      readonly name: string;
      readonly steps?: readonly Readonly<Record<string, unknown>>[];
    }
  | { readonly op: "clone_action"; readonly source_name: string; readonly new_name: string }
  | { readonly op: "rename_action"; readonly old_name: string; readonly new_name: string }
  | { readonly op: "delete_action"; readonly name: string }
  | {
      readonly op: "update_action_step";
      readonly action_name: string;
      readonly index: number;
      readonly fields: Readonly<Record<string, unknown>>;
    }
  | {
      readonly op: "create_condition";
      readonly name: string;
      readonly config: Readonly<Record<string, unknown>>;
    }
  | {
      readonly op: "clone_condition";
      readonly source_name: string;
      readonly new_name: string;
    }
  | {
      readonly op: "rename_condition";
      readonly old_name: string;
      readonly new_name: string;
    }
  | { readonly op: "delete_condition"; readonly name: string }
  | {
      readonly op: "update_condition";
      readonly name: string;
      readonly fields: Readonly<Record<string, unknown>>;
    };

export interface DomainDiffEntry {
  readonly element_kind: "workflow" | "state" | "action" | "condition" | "transition" | string;
  readonly element_id: string;
  readonly change_kind:
    | "created"
    | "deleted"
    | "modified"
    | "renamed"
    | "reordered"
    | "field_changed"
    | "reference_changed"
    | string;
  readonly field?: string;
  readonly before_digest?: string;
  readonly after_digest?: string;
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface WasmApplyOperationsResult {
  readonly applied: boolean;
  readonly raw_json?: string;
  readonly sha256?: string;
  readonly diagnostics: readonly WasmCheckDiagnostic[];
  readonly diff: readonly DomainDiffEntry[];
}

export interface WasmDiffWorkflowResult {
  readonly diff: readonly DomainDiffEntry[];
  readonly identical: boolean;
}

export type WasmRpcResult<T> =
  | { readonly status: "ok"; readonly data: T }
  | {
      readonly status: "unavailable";
      readonly code: "WASM_UNAVAILABLE";
      readonly message: string;
    }
  | {
      readonly status: "error";
      readonly code: string;
      readonly message: string;
    };

export type WasmWorkerAction =
  | "get_contract_info"
  | "parse_workflow"
  | "get_contextual_schema"
  | "apply_operations"
  | "diff_workflow";

export interface WasmWorkerRequest {
  readonly id: number;
  readonly action: WasmWorkerAction;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface WasmWorkerResponse {
  readonly id: number;
  readonly result: WasmRpcResult<unknown>;
}

/**
 * Invokes `baas_afw_invoke(reqPtr, reqByteLen, outLenPtr)` across the Contract C WASM boundary,
 * guaranteeing `_free(reqPtr)`, `_free(outLenPtr)`, and `_baas_afw_free(resPtr)` in `finally`.
 *
 * Heap views (`mod.HEAPU8`, `mod.HEAPU32`) are re-read after every WASM call so Emscripten
 * linear memory growth (`memory.grow`) never causes detached ArrayBuffer reads.
 */
export function invokeContractCAbi(
  mod: BaasAfwWasmModule,
  request: string | Readonly<Record<string, unknown>>
): unknown {
  const utf8Text = typeof request === "string" ? request : JSON.stringify(request);
  const reqBytes = new TextEncoder().encode(utf8Text);
  const allocLen = Math.max(1, reqBytes.byteLength);

  let reqPtr = 0;
  let outLenPtr = 0;
  let resPtr = 0;

  try {
    reqPtr = mod._malloc(allocLen);
    if (!reqPtr) {
      throw new Error("WASM _malloc failed for request payload");
    }
    outLenPtr = mod._malloc(4);
    if (!outLenPtr) {
      throw new Error("WASM _malloc failed for out_len pointer");
    }

    mod.HEAPU8.subarray(reqPtr, reqPtr + reqBytes.byteLength).set(reqBytes);
    mod.HEAPU32[outLenPtr >>> 2] = 0;

    resPtr = mod._baas_afw_invoke(reqPtr, reqBytes.byteLength, outLenPtr);
    if (!resPtr) {
      throw new Error("WASM _baas_afw_invoke returned nullptr");
    }

    let outLen = mod.HEAPU32[outLenPtr >>> 2];
    const heapAfterInvoke = mod.HEAPU8;
    if (outLen === 0) {
      let cursor = resPtr;
      const limit = heapAfterInvoke.byteLength;
      while (cursor < limit && heapAfterInvoke[cursor] !== 0) {
        cursor += 1;
      }
      outLen = cursor - resPtr;
    }

    const responseBytes = heapAfterInvoke.slice(resPtr, resPtr + outLen);
    const responseText = new TextDecoder("utf-8", { fatal: true }).decode(responseBytes);
    return JSON.parse(responseText);
  } finally {
    if (resPtr) {
      mod._baas_afw_free(resPtr);
    }
    if (outLenPtr) {
      mod._free(outLenPtr);
    }
    if (reqPtr) {
      mod._free(reqPtr);
    }
  }
}
