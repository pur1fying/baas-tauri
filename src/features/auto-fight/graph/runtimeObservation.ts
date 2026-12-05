import {
  INITIAL_RUNTIME_STATE,
  runtimeReducer,
} from "@/features/auto-fight/graph/runtimeReducer";
import type {
  RuntimeEvent,
  RuntimeVisualState,
} from "@/features/auto-fight/graph/runtimeTypes";

export interface ObservedRuntimeEvent {
  readonly sequence: number;
  readonly event: RuntimeEvent;
}

export interface RuntimeObservationState {
  readonly runId: string;
  readonly workflowId: string;
  readonly resourceIdentity?: string;
  readonly lastWireSeq: number;
  readonly visual: RuntimeVisualState;
  readonly events: readonly ObservedRuntimeEvent[];
}

const MAX_OBSERVED_EVENTS = 500;

export function createRuntimeObservationState(
  runId: string,
  workflowId = "",
  resourceIdentity?: string
): RuntimeObservationState {
  return {
    runId,
    workflowId,
    resourceIdentity,
    lastWireSeq: -1,
    visual: INITIAL_RUNTIME_STATE,
    events: [],
  };
}

export function runtimeObservationReducer(
  state: RuntimeObservationState,
  event: RuntimeEvent,
  wireSeq?: number
): RuntimeObservationState {
  if (event.type === "run-reset") {
    return createRuntimeObservationState(state.runId, state.workflowId, state.resourceIdentity);
  }

  if (wireSeq !== undefined && wireSeq <= state.lastWireSeq) {
    return state;
  }

  const nextSeq = wireSeq ?? (state.events.at(-1)?.sequence ?? 0) + 1;
  const nextEvents = [...state.events, { sequence: nextSeq, event }];
  const boundedEvents =
    nextEvents.length > MAX_OBSERVED_EVENTS
      ? nextEvents.slice(nextEvents.length - MAX_OBSERVED_EVENTS)
      : nextEvents;

  return {
    ...state,
    lastWireSeq: wireSeq !== undefined ? wireSeq : state.lastWireSeq,
    visual: runtimeReducer(state.visual, event),
    events: boundedEvents,
  };
}
