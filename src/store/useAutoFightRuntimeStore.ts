import { create } from "zustand";

import { createEdgeId } from "@/features/auto-fight/graph/graphProjection";
import {
  createRuntimeObservationState,
  runtimeObservationReducer,
  type RuntimeObservationState,
} from "@/features/auto-fight/graph/runtimeObservation";
import type {
  ContractAWireEvent,
  RuntimeEvent,
} from "@/features/auto-fight/graph/runtimeTypes";

export function runtimeStoreKey(configId: string, workflowId: string): string {
  return `${configId || "default"}:${workflowId || "unknown"}`;
}

export function contractAWireToRuntimeEvent(wire: ContractAWireEvent): RuntimeEvent {
  switch (wire.kind) {
    case "run-started":
      return { type: "run-started", stateId: wire.state_id, tsMs: wire.ts_ms };
    case "state-entered":
      return { type: "state-entered", stateId: wire.state_id, tsMs: wire.ts_ms };
    case "action-started":
      return {
        type: "action-started",
        stateId: wire.state_id,
        actionId: wire.action_id,
        tsMs: wire.ts_ms,
      };
    case "action-completed":
      return {
        type: "action-completed",
        stateId: wire.state_id,
        actionId: wire.action_id,
        success: wire.success !== false,
        tsMs: wire.ts_ms,
      };
    case "transition-selected":
      return {
        type: "transition-selected",
        edgeId: createEdgeId(wire.from, wire.transition_kind, wire.transition_index ?? 0),
        from: wire.from,
        to: wire.to,
        kind: wire.transition_kind,
        tsMs: wire.ts_ms,
      };
    case "run-completed":
      return { type: "run-completed", stateId: wire.state_id, tsMs: wire.ts_ms };
    case "run-failed":
      return {
        type: "run-failed",
        message: wire.message,
        stateId: wire.state_id,
        tsMs: wire.ts_ms,
      };
  }
}

export function isValidContractAWireEvent(value: unknown): value is ContractAWireEvent {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.workflow_id !== "string" || !rec.workflow_id) return false;
  if (typeof rec.run_id !== "string" || !rec.run_id) return false;
  if (typeof rec.seq !== "number" || !Number.isFinite(rec.seq)) return false;
  if (typeof rec.kind !== "string") return false;

  switch (rec.kind) {
    case "run-started":
    case "state-entered":
      return typeof rec.state_id === "string" && rec.state_id.length > 0;
    case "action-started":
    case "action-completed":
      return typeof rec.state_id === "string" && typeof rec.action_id === "string";
    case "transition-selected":
      return (
        typeof rec.from === "string" &&
        typeof rec.to === "string" &&
        (rec.transition_kind === "condition" ||
          rec.transition_kind === "default" ||
          rec.transition_kind === "action-fail")
      );
    case "run-completed":
      return rec.state_id === undefined || typeof rec.state_id === "string";
    case "run-failed":
      return typeof rec.message === "string";
    default:
      return false;
  }
}

export interface AutoFightRuntimeStoreState {
  readonly observations: Readonly<Record<string, RuntimeObservationState>>;
  readonly latestKeyByProfile: Readonly<Record<string, string>>;
  ingestWireEvent: (wire: unknown, fallbackConfigId?: string) => boolean;
  clearObservation: (configId: string, workflowId?: string) => void;
  resetAll: () => void;
}

export const useAutoFightRuntimeStore = create<AutoFightRuntimeStoreState>((set) => ({
  observations: {},
  latestKeyByProfile: {},

  ingestWireEvent: (rawWire, fallbackConfigId) => {
    if (!isValidContractAWireEvent(rawWire)) return false;
    const configId = rawWire.config_id ?? fallbackConfigId ?? "default";
    const key = runtimeStoreKey(configId, rawWire.workflow_id);
    const runtimeEvent = contractAWireToRuntimeEvent(rawWire);

    let accepted = false;
    set((state) => {
      const existing = state.observations[key];
      const base =
        existing && existing.runId === rawWire.run_id
          ? existing
          : createRuntimeObservationState(
              rawWire.run_id,
              rawWire.workflow_id,
              rawWire.resource_identity
            );

      if (rawWire.seq <= base.lastWireSeq) {
        return state;
      }

      accepted = true;
      const updated = runtimeObservationReducer(base, runtimeEvent, rawWire.seq);
      return {
        observations: {
          ...state.observations,
          [key]: updated,
        },
        latestKeyByProfile: {
          ...state.latestKeyByProfile,
          [configId]: key,
        },
      };
    });
    return accepted;
  },

  clearObservation: (configId, workflowId) => {
    set((state) => {
      if (workflowId) {
        const key = runtimeStoreKey(configId, workflowId);
        if (!(key in state.observations)) return state;
        const nextObs = { ...state.observations };
        delete nextObs[key];
        const nextLatest = { ...state.latestKeyByProfile };
        if (nextLatest[configId] === key) delete nextLatest[configId];
        return { observations: nextObs, latestKeyByProfile: nextLatest };
      }
      const prefix = `${configId}:`;
      const nextObs = Object.fromEntries(
        Object.entries(state.observations).filter(([k]) => !k.startsWith(prefix))
      );
      const nextLatest = { ...state.latestKeyByProfile };
      delete nextLatest[configId];
      return { observations: nextObs, latestKeyByProfile: nextLatest };
    });
  },

  resetAll: () => set({ observations: {}, latestKeyByProfile: {} }),
}));
