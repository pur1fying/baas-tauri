import { beforeEach, describe, expect, it } from "vitest";

import {
  activateDetailTab,
  closeDetailTab,
  createDetailTabsState,
  createRuntimeObservationState,
  openDetailTab,
  pinDetailTab,
  runtimeObservationReducer,
} from "@/features/auto-fight";
import {
  runtimeStoreKey,
  useAutoFightRuntimeStore,
} from "@/store/useAutoFightRuntimeStore";
import { NavigationHistory } from "@/shared/NavigationHistory";
import { androidBackDestination, MOBILE_PAGE_KEYS, normalizePageKey } from "@/shared/PageKey";

describe("Contract A runtime reducer and useAutoFightRuntimeStore", () => {
  beforeEach(() => {
    useAutoFightRuntimeStore.getState().resetAll();
  });

  it("animates transition-selected before target state-entered in runtimeObservationReducer", () => {
    let obs = createRuntimeObservationState("run-1", "hovercraft");
    obs = runtimeObservationReducer(
      obs,
      { type: "run-started", stateId: "opening" },
      1
    );
    expect(obs.visual.activeStateId).toBe("opening");

    obs = runtimeObservationReducer(
      obs,
      {
        type: "transition-selected",
        edgeId: "opening:condition:0",
        from: "opening",
        to: "burst_cycle",
        kind: "condition",
      },
      2
    );
    expect(obs.visual.activeStateId).toBe("opening");
    expect(obs.visual.activeEdgeId).toBe("opening:condition:0");
    expect(obs.visual.pendingStateId).toBe("burst_cycle");

    obs = runtimeObservationReducer(
      obs,
      { type: "state-entered", stateId: "burst_cycle" },
      3
    );
    expect(obs.visual.activeStateId).toBe("burst_cycle");
    expect(obs.visual.activeEdgeId).toBeUndefined();
    expect(obs.visual.pendingStateId).toBeUndefined();
    expect(obs.visual.visitedStateIds).toEqual(["opening", "burst_cycle"]);
  });

  it("ingests Contract A wire events, deduplicates stale seq, and resets on new run_id", () => {
    const store = useAutoFightRuntimeStore.getState();

    expect(
      store.ingestWireEvent({
        protocol_version: 1,
        config_id: "profile-a",
        workflow_id: "raid-insane",
        run_id: "run-100",
        seq: 1,
        kind: "run-started",
        state_id: "start",
      })
    ).toBe(true);

    // Duplicate seq=1 must be ignored.
    expect(
      store.ingestWireEvent({
        config_id: "profile-a",
        workflow_id: "raid-insane",
        run_id: "run-100",
        seq: 1,
        kind: "state-entered",
        state_id: "wrong",
      })
    ).toBe(false);

    // Condition transition index 2 maps to exact handle id `start:condition:2`.
    expect(
      store.ingestWireEvent({
        config_id: "profile-a",
        workflow_id: "raid-insane",
        run_id: "run-100",
        seq: 2,
        kind: "transition-selected",
        from: "start",
        to: "phase2",
        transition_kind: "condition",
        transition_index: 2,
      })
    ).toBe(true);

    const key = runtimeStoreKey("profile-a", "raid-insane");
    const snap1 = useAutoFightRuntimeStore.getState().observations[key];
    expect(snap1?.visual.activeEdgeId).toBe("start:condition:2");
    expect(snap1?.visual.pendingStateId).toBe("phase2");
    expect(useAutoFightRuntimeStore.getState().latestKeyByProfile["profile-a"]).toBe(key);

    // Starting a brand-new run_id resets seq watermark and visited state history.
    expect(
      store.ingestWireEvent({
        config_id: "profile-a",
        workflow_id: "raid-insane",
        run_id: "run-200",
        seq: 1,
        kind: "run-started",
        state_id: "opening",
      })
    ).toBe(true);

    const snap2 = useAutoFightRuntimeStore.getState().observations[key];
    expect(snap2?.runId).toBe("run-200");
    expect(snap2?.events).toHaveLength(1);
    expect(snap2?.visual.activeStateId).toBe("opening");
  });

  it("manages preview and pinned detail tabs cleanly", () => {
    let state = createDetailTabsState();
    state = openDetailTab(state, { kind: "state", id: "s1", name: "State 1" });
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0]?.isPreview).toBe(true);

    // Opening another unpinned resource reuses the preview slot.
    state = openDetailTab(state, { kind: "action", id: "a1", name: "Action 1" });
    expect(state.tabs).toHaveLength(1);
    expect(state.activeKey).toBe("action:a1");

    // Pinning keeps the tab when opening a subsequent preview tab.
    state = pinDetailTab(state, "action:a1");
    state = openDetailTab(state, { kind: "condition", id: "c1", name: "Cond 1" });
    expect(state.tabs).toHaveLength(2);

    state = activateDetailTab(state, "action:a1");
    expect(state.activeKey).toBe("action:a1");

    state = closeDetailTab(state, "action:a1");
    expect(state.tabs).toHaveLength(1);
    expect(state.activeKey).toBe("condition:c1");
  });

  it("normalizes PageKey autofight and preserves profile-scoped navigation history", () => {
    expect(normalizePageKey("autofight")).toBe("autofight");
    expect(MOBILE_PAGE_KEYS).toEqual(["home", "scheduler", "configuration", "settings"]);
    expect(androidBackDestination("autofight")).toBe("home");

    const history = new NavigationHistory();
    let current = { page: "home" as const, profileId: "cn-1" };
    history.attach((view) => {
      current = view as typeof current;
      return true;
    });
    history.observe({ page: "home", profileId: "cn-1" }, ["cn-1"]);
    history.observe({ page: "autofight", profileId: "cn-1" }, ["cn-1"]);
    expect(history.back()).toBe(true);
    expect(current).toEqual({ page: "home", profileId: "cn-1" });
    expect(history.forward()).toBe(true);
    expect(current).toEqual({ page: "autofight", profileId: "cn-1" });
  });
});
