import type {
  RuntimeEvent,
  RuntimeVisualState,
} from "@/features/auto-fight/graph/runtimeTypes";

export const INITIAL_RUNTIME_STATE: RuntimeVisualState = Object.freeze({
  status: "idle",
  visitedStateIds: [],
});

function appendVisit(visits: readonly string[], stateId: string | undefined): readonly string[] {
  if (!stateId) return visits;
  return visits.at(-1) === stateId ? visits : [...visits, stateId];
}

export function runtimeReducer(
  state: RuntimeVisualState,
  event: RuntimeEvent
): RuntimeVisualState {
  switch (event.type) {
    case "run-started":
      return {
        status: "running",
        activeStateId: event.stateId,
        visitedStateIds: [event.stateId],
      };
    case "action-started":
      return {
        ...state,
        status: "running",
        activeStateId: event.stateId,
        activeActionId: event.actionId,
        visitedStateIds: appendVisit(state.visitedStateIds, event.stateId),
      };
    case "action-completed":
      return {
        ...state,
        activeActionId: state.activeActionId === event.actionId ? undefined : state.activeActionId,
      };
    case "transition-selected":
      return {
        ...state,
        status: "running",
        activeStateId: event.from,
        activeActionId: undefined,
        activeEdgeId: event.edgeId,
        pendingStateId: event.to,
      };
    case "state-entered": {
      const visitsWithSource = appendVisit(state.visitedStateIds, state.activeStateId);
      return {
        ...state,
        status: "running",
        activeStateId: event.stateId,
        activeActionId: undefined,
        activeEdgeId: undefined,
        pendingStateId: undefined,
        visitedStateIds: appendVisit(visitsWithSource, event.stateId),
      };
    }
    case "run-paused":
      return { ...state, status: "paused" };
    case "run-resumed":
      return { ...state, status: "running" };
    case "run-completed":
      return {
        ...state,
        status: "completed",
        activeStateId: undefined,
        activeActionId: undefined,
        activeEdgeId: undefined,
        pendingStateId: undefined,
        visitedStateIds: appendVisit(
          state.visitedStateIds,
          event.stateId ?? state.activeStateId
        ),
      };
    case "run-failed":
      return {
        ...state,
        status: "failed",
        activeStateId: event.stateId ?? state.activeStateId,
        activeActionId: undefined,
        activeEdgeId: undefined,
        pendingStateId: undefined,
        errorMessage: event.message,
      };
    case "run-reset":
      return INITIAL_RUNTIME_STATE;
  }
}
