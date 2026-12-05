import type { TransitionKind } from "@/features/auto-fight/model/workflow";

/**
 * Contract A wire event emitted as NDJSON by BAAS_APP and relayed by Python
 * service/channels/provider.py over WebSocket, Named Pipe, Shared Memory, and Android loopback.
 */
export type ContractAWireEvent = {
  readonly protocol_version?: number;
  readonly config_id?: string;
  readonly workflow_id: string;
  readonly version_id?: string;
  readonly resource_identity?: string;
  readonly run_id: string;
  readonly seq: number;
  readonly ts_ms?: number;
} & (
  | { readonly kind: "run-started"; readonly state_id: string }
  | { readonly kind: "state-entered"; readonly state_id: string }
  | {
      readonly kind: "action-started";
      readonly state_id: string;
      readonly action_id: string;
    }
  | {
      readonly kind: "action-completed";
      readonly state_id: string;
      readonly action_id: string;
      readonly success?: boolean;
    }
  | {
      readonly kind: "transition-selected";
      readonly from: string;
      readonly to: string;
      readonly transition_kind: TransitionKind;
      readonly transition_index?: number;
    }
  | { readonly kind: "run-completed"; readonly state_id?: string }
  | { readonly kind: "run-failed"; readonly message: string; readonly state_id?: string }
);

/**Normalized frontend runtime event consumed by runtimeReducer and runtimeObservationReducer.*/
export type RuntimeEvent =
  | { readonly type: "run-started"; readonly stateId: string; readonly tsMs?: number }
  | { readonly type: "state-entered"; readonly stateId: string; readonly tsMs?: number }
  | {
      readonly type: "action-started";
      readonly stateId: string;
      readonly actionId: string;
      readonly tsMs?: number;
    }
  | {
      readonly type: "action-completed";
      readonly stateId: string;
      readonly actionId: string;
      readonly success: boolean;
      readonly tsMs?: number;
    }
  | {
      readonly type: "transition-selected";
      readonly edgeId: string;
      readonly from: string;
      readonly to: string;
      readonly kind: TransitionKind;
      readonly tsMs?: number;
    }
  | { readonly type: "run-paused" }
  | { readonly type: "run-resumed" }
  | { readonly type: "run-completed"; readonly stateId?: string; readonly tsMs?: number }
  | {
      readonly type: "run-failed";
      readonly message: string;
      readonly stateId?: string;
      readonly tsMs?: number;
    }
  | { readonly type: "run-reset" };

export type RuntimeStatus = "idle" | "running" | "paused" | "completed" | "failed";

export interface RuntimeVisualState {
  readonly status: RuntimeStatus;
  readonly activeStateId?: string;
  readonly activeActionId?: string;
  readonly activeEdgeId?: string;
  readonly pendingStateId?: string;
  readonly visitedStateIds: readonly string[];
  readonly errorMessage?: string;
}
