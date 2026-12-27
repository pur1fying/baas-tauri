import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  Bot,
  Database,
  FileCode2,
  FolderOpen,
  GitBranch,
  Globe,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  Pause,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  SkipForward,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import {
  preflightWorkflow,
  resolvePreflightTarget,
  type WorkflowPreflightResult,
} from "@/features/auto-fight/diagnostics/workflowPreflight";
import { useApp } from "@/context/AppContext";
import {
  activateDetailTab,
  closeDetailTab,
  computeTextSha256Hex,
  createDetailTabsState,
  createRuntimeObservationState,
  deleteLocalWorkflow,
  DetailDock,
  DiagnosticsPanel,
  getLocalWorkflow,
  HubPanel,
  INITIAL_RUNTIME_STATE,
  listLocalWorkflows,
  openDetailTab,
  validateAxisDocument,
  pinDetailTab,
  runtimeObservationReducer,
  SAMPLE_SIMULATION_SCENARIOS,
  SAMPLE_WORKFLOW_ID,
  SAMPLE_WORKFLOW_JSON,
  StateGraph,
  type DetailResourceRef,
  type LayoutDirection,
  type LocalWorkflowSummary,
  type ObservedRuntimeEvent,
  type SampleSimulationScenario,
  type StateGraphHandle,
  type WorkflowParseOutcome,
} from "@/features/auto-fight";
import "@/features/auto-fight/styles/graph.css";
import { useAppTranslation } from "@/shared/useAppTranslation";
import {
  isAuthoringDraftDirty,
  useAutoFightAuthoringStore,
} from "@/store/useAutoFightAuthoringStore";
import {
  runtimeStoreKey,
  useAutoFightRuntimeStore,
} from "@/store/useAutoFightRuntimeStore";
import {
  AUTOFIGHT_ANNOTATION_OPEN_EVENT,
  AUTOFIGHT_OPEN_EVENT,
  useAutoFightWorkbenchStore,
} from "@/store/useAutoFightWorkbenchStore";
import { serverMap } from "@/shared/GlobalUtilities";
import { useWebSocketStore } from "@/store/WebsocketStore";
import type { ProfileProps } from "@/types/app";

const LazyAnnotationWorkbench = React.lazy(
  () => import("@/features/auto-fight/annotation/AnnotationWorkbench")
);

type ActiveSelection =
  | { readonly source: "sample"; readonly id: string }
  | { readonly source: "local"; readonly id: string }
  | { readonly source: "uploaded"; readonly id: string };

type CenterTab = "graph" | "events" | "diagnostics" | "hub";

function describeRuntimeEvent(event: ObservedRuntimeEvent["event"]): string {
  switch (event.type) {
    case "run-started":
      return `run-started -> ${event.stateId}`;
    case "state-entered":
      return `state-entered -> ${event.stateId}`;
    case "action-started":
      return `action-started -> ${event.stateId} / ${event.actionId}`;
    case "action-completed":
      return `action-completed -> ${event.actionId} (${event.success ? "ok" : "fail"})`;
    case "transition-selected":
      return `transition-selected (${event.kind}) ${event.from} -> ${event.to}`;
    case "run-paused":
      return "run-paused";
    case "run-resumed":
      return "run-resumed";
    case "run-completed":
      return `run-completed${event.stateId ? ` @ ${event.stateId}` : ""}`;
    case "run-failed":
      return `run-failed: ${event.message}`;
    case "run-reset":
      return "run-reset";
  }
}

const AutoFightPage: React.FC<ProfileProps> = ({ profileId }) => {
  const { t } = useAppTranslation();
  const { activeProfile } = useApp();
  const effectiveProfileId = profileId ?? activeProfile?.id ?? "default";
  const profileRawServer = useWebSocketStore(
    (state) => state.configStore[effectiveProfileId]?.server
  );

  const raidSubMode = useAutoFightWorkbenchStore((s) => s.raidSubMode);
  const setRaidSubMode = useAutoFightWorkbenchStore((s) => s.setRaidSubMode);
  const uploadedWorkflows = useAutoFightWorkbenchStore((s) => s.uploadedWorkflows);
  const upsertUploadedWorkflow = useAutoFightWorkbenchStore((s) => s.upsertUploadedWorkflow);
  const consumeRequestedWorkflow = useAutoFightWorkbenchStore(
    (s) => s.consumeRequestedWorkflow
  );

  // Authoring store state (single-writer lease + Undo/Redo + WASM contract info).
  const authoringSlug = useAutoFightAuthoringStore((s) => s.slug);
  const authoringSourceKind = useAutoFightAuthoringStore((s) => s.sourceKind);
  const authoringRawJson = useAutoFightAuthoringStore((s) => s.rawJson);
  const draftSha256 = useAutoFightAuthoringStore((s) => s.draftSha256);
  const diskSha256 = useAutoFightAuthoringStore((s) => s.diskSha256);
  const writerLease = useAutoFightAuthoringStore((s) => s.writerLease);
  const undoStack = useAutoFightAuthoringStore((s) => s.undoStack);
  const redoStack = useAutoFightAuthoringStore((s) => s.redoStack);
  const contractInfo = useAutoFightAuthoringStore((s) => s.contractInfo);
  const authoringBusy = useAutoFightAuthoringStore((s) => s.busy);
  const conflictState = useAutoFightAuthoringStore((s) => s.conflictState);
  const dirtyMcpPrompt = useAutoFightAuthoringStore((s) => s.dirtyMcpPrompt);

  const probeContractInfo = useAutoFightAuthoringStore((s) => s.probeContractInfo);
  const openAuthoringDocument = useAutoFightAuthoringStore((s) => s.openDocument);
  const undoEdit = useAutoFightAuthoringStore((s) => s.undo);
  const redoEdit = useAutoFightAuthoringStore((s) => s.redo);
  const toggleMcpMode = useAutoFightAuthoringStore((s) => s.toggleMcpMode);
  const dismissDirtyMcpPrompt = useAutoFightAuthoringStore((s) => s.dismissDirtyMcpPrompt);
  const discardDraftChanges = useAutoFightAuthoringStore((s) => s.discardDraftChanges);
  const reloadFromDisk = useAutoFightAuthoringStore((s) => s.reloadFromDisk);
  const compareConflictWithDisk = useAutoFightAuthoringStore(
    (s) => s.compareConflictWithDisk
  );
  const dismissConflict = useAutoFightAuthoringStore((s) => s.dismissConflict);
  const onExternalDiskSnapshot = useAutoFightAuthoringStore((s) => s.onExternalDiskSnapshot);
  const saveToDisk = useAutoFightAuthoringStore((s) => s.saveToDisk);

  const isDirty = isAuthoringDraftDirty({
    sourceKind: authoringSourceKind,
    draftSha256,
    diskSha256,
    undoStack,
  });

  const [selection, setActiveSelection] = useState<ActiveSelection>({
    source: "sample",
    id: SAMPLE_WORKFLOW_ID,
  });
  const [localList, setLocalList] = useState<readonly LocalWorkflowSummary[]>([]);
  const [localOffline, setLocalOffline] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const selectionRevision = useRef(0);
  const setSelection = useCallback((next: ActiveSelection) => {
    setLoadingDoc(false);
    setActiveSelection(next);
    return ++selectionRevision.current;
  }, []);
  const [loadedLocalDoc, setLoadedLocalDoc] = useState<{
    meta?: Readonly<Record<string, unknown>>;
    slug: string;
    name: string;
    rawJsonText: string;
    sha256: string;
  } | null>(null);

  const [direction, setDirection] = useState<LayoutDirection>("left-to-right");
  const [centerTab, setCenterTab] = useState<CenterTab>("graph");
  const [followActive, setFollowActive] = useState(true);
  const [railOpen, setRailOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [resourceSearch, setResourceSearch] = useState("");
  const [tabsState, setTabsState] = useState(createDetailTabsState);
  const [isDragOver, setIsDragOver] = useState(false);

  // Offline demo simulation controller when viewing built-in sample workflow.
  const [simScenarioId, setSimScenarioId] =
    useState<SampleSimulationScenario["id"]>("condition-path");
  const [simStepIndex, setSimStepIndex] = useState(0);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simObservation, setSimObservation] = useState(() =>
    createRuntimeObservationState("demo-simulation", SAMPLE_WORKFLOW_ID)
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const graphRef = useRef<StateGraphHandle>(null);

  useEffect(() => {
    void probeContractInfo();
  }, [probeContractInfo]);

  // Seed authoring store with built-in sample on initial mount.
  useEffect(() => {
    if (selection.source === "sample") {
      void openAuthoringDocument({
        slug: SAMPLE_WORKFLOW_ID,
        sourceKind: "sample",
        rawJson: SAMPLE_WORKFLOW_JSON,
        diskSha256: null,
      });
    }
  }, [openAuthoringDocument, selection.source]);

  const triggerReady = useWebSocketStore(
    (state) =>
      state._auth_phase === "authenticated" &&
      state.connections.trigger?.readyState === 1 &&
      (state.transportMode === "pipe" ||
        state.transportMode === "shm" ||
        (state.transportMode === "websocket" && Boolean(state._session?.sessionId)))
  );

  const refreshLocalList = useCallback(async () => {
    setLoadingList(true);
    try {
      const result = await listLocalWorkflows();
      setLocalList(result.items);
      setLocalOffline(result.offline);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocalList();
  }, [refreshLocalList, triggerReady]);

  const handleDeleteLocalWorkflow = useCallback(
    async (item: LocalWorkflowSummary) => {
      try {
        await deleteLocalWorkflow(item.slug, item.sha256);
        if (selection.source === "local" && selection.id === item.slug) {
          setLoadedLocalDoc(null);
          setSelection({ source: "sample", id: SAMPLE_WORKFLOW_ID });
          setTabsState(createDetailTabsState());
        }
        await refreshLocalList();
      } catch (error) {
        toast.error(t("autofight.saveFailed"), {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [refreshLocalList, selection, t]
  );

  const selectLocalWorkflow = useCallback(
    async (slug: string) => {
      const revision = setSelection({ source: "local", id: slug });
      setLoadingDoc(true);
      try {
        const doc = await getLocalWorkflow(slug);
        if (revision !== selectionRevision.current) return;
        setLoadedLocalDoc({
          slug: doc.slug,
          meta: doc.meta,
          name: doc.name,
          rawJsonText: doc.rawJsonText,
          sha256: doc.sha256,
        });
        await openAuthoringDocument({
          slug: doc.slug,
          sourceKind: "local",
          rawJson: doc.rawJsonText,
          diskSha256: doc.sha256,
          sha256: doc.sha256,
        });
        setTabsState(createDetailTabsState());
      } catch (error) {
        toast.error(t("autofight.loadFailed"), {
          description: error instanceof Error ? error.message : String(error),
        });
      } finally {
        if (revision === selectionRevision.current) setLoadingDoc(false);
      }
    },
    [openAuthoringDocument, t]
  );

  // Live-reload watcher while `--mcp` owns the writer lease on a local workflow.
  useEffect(() => {
    if (writerLease !== "mcp" || selection.source !== "local") return;
    const targetSlug = selection.id;
    const revision = selectionRevision.current;
    const interval = setInterval(() => {
      void getLocalWorkflow(targetSlug)
        .then((doc) => {
          if (revision !== selectionRevision.current) return;
          const status = onExternalDiskSnapshot({
            rawJsonText: doc.rawJsonText,
            sha256: doc.sha256,
          });
          if (status === "reloaded") {
            setLoadedLocalDoc({
              slug: doc.slug,
              meta: doc.meta,
              name: doc.name,
              rawJsonText: doc.rawJsonText,
              sha256: doc.sha256,
            });
          }
        })
        .catch(() => {
          /* Ignore transient read failures during atomic file replacement. */
        });
    }, 1500);
    return () => clearInterval(interval);
  }, [onExternalDiskSnapshot, selection, writerLease]);

  // Handle deep-link requests from TacticalConfig ("Open in Auto-Fight Workbench").
  useEffect(() => {
    const handleRequested = () => {
      const slug = consumeRequestedWorkflow();
      if (!slug) return;
      if (slug === SAMPLE_WORKFLOW_ID) {
        setSelection({ source: "sample", id: SAMPLE_WORKFLOW_ID });
        return;
      }
      const uploaded = useAutoFightWorkbenchStore
        .getState()
        .uploadedWorkflows.find((item) => item.id === slug);
      if (uploaded) {
        setSelection({ source: "uploaded", id: uploaded.id });
        void openAuthoringDocument({
          slug: uploaded.id,
          sourceKind: "uploaded",
          rawJson: uploaded.rawJsonText,
          diskSha256: null,
          sha256: uploaded.sha256,
        });
        return;
      }
      void selectLocalWorkflow(slug);
    };
    handleRequested();
    const handleAnnotationRequested = () => {
      setRaidSubMode("annotation");
    };
    window.addEventListener(AUTOFIGHT_OPEN_EVENT, handleRequested);
    window.addEventListener(AUTOFIGHT_ANNOTATION_OPEN_EVENT, handleAnnotationRequested);
    return () => {
      window.removeEventListener(AUTOFIGHT_OPEN_EVENT, handleRequested);
      window.removeEventListener(AUTOFIGHT_ANNOTATION_OPEN_EVENT, handleAnnotationRequested);
    };
  }, [consumeRequestedWorkflow, openAuthoringDocument, selectLocalWorkflow, setRaidSubMode]);

  const profileServer = useWebSocketStore((state) => {
    const configured = state.configStore[effectiveProfileId]?.server;
    return (configured && serverMap[configured]) || "CN";
  });
  const uploaded = selection.source === "uploaded"
    ? uploadedWorkflows.find((item) => item.id === selection.id)
    : undefined;
  const local = selection.source === "local" && selection.id === loadedLocalDoc?.slug
    ? loadedLocalDoc : undefined;
  const localSummary = local && localList.find((item) => item.slug === local.slug);
  const server = typeof local?.meta?.server === "string"
    ? local.meta.server
    : localSummary?.server ?? profileServer;
  const defaultLanguage = server === "JP" ? "ja-jp" : server === "Global" ? "en-us" : "zh-cn";
  const language = typeof local?.meta?.language === "string"
    ? local.meta.language
    : localSummary?.language ?? defaultLanguage;
  const rawJson = authoringSlug === selection.id && authoringSourceKind === selection.source
    ? authoringRawJson
    : uploaded?.rawJsonText ?? local?.rawJsonText ?? (selection.source === "sample" ? SAMPLE_WORKFLOW_JSON : null);
  const name = uploaded?.filename ?? local?.name ?? selection.id;
  const axisInput = useMemo(
    () => rawJson === null ? null : { rawJson, id: selection.id, name, server, language },
    [rawJson, selection.id, name, server, language]
  );
  const [checked, setChecked] = useState<{
    input: NonNullable<typeof axisInput>;
    outcome: WorkflowParseOutcome;
  } | null>(null);

  useEffect(() => {
    if (!axisInput) return;
    let current = true;
    void validateAxisDocument(axisInput).then((outcome) => {
      if (!current) return;
      setChecked({ input: axisInput, outcome });
      if (!outcome.ok) setCenterTab((tab) => tab === "graph" ? "diagnostics" : tab);
    });
    return () => {
      current = false;
    };
  }, [axisInput]);

  const parseOutcome = checked && checked.input === axisInput ? checked.outcome : null;
  const activeWorkflow = parseOutcome?.workflow ?? null;
  const diagnostics = parseOutcome?.diagnostics ?? [];
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const preflightInput = useMemo(() => {
    if (loadingDoc || authoringSlug !== selection.id || authoringSourceKind !== selection.source) {
      return null;
    }
    const metadata =
      selection.source === "local" ? localList.find((item) => item.slug === selection.id) : undefined;
    return {
      profileId: effectiveProfileId,
      rawJson: authoringRawJson,
      structuralDiagnostics: diagnostics,
      ...resolvePreflightTarget(profileRawServer, metadata),
    };
  }, [
    authoringRawJson,
    authoringSlug,
    authoringSourceKind,
    diagnostics,
    effectiveProfileId,
    loadingDoc,
    localList,
    profileRawServer,
    selection,
  ]);
  const [preflight, setPreflight] = useState<{
    readonly input: NonNullable<typeof preflightInput>;
    readonly result?: WorkflowPreflightResult;
  } | null>(null);
  const visiblePreflight = preflight?.input === preflightInput ? preflight : null;
  const isCheckingWorkflow = visiblePreflight !== null && !visiblePreflight.result;

  const handlePreflightWorkflow = useCallback(async () => {
    if (!preflightInput || isCheckingWorkflow) return;
    const request = { input: preflightInput };
    setPreflight(request);
    setCenterTab("diagnostics");
    const result = await preflightWorkflow(request.input);
    setPreflight((current) => (current === request ? { ...request, result } : current));
  }, [isCheckingWorkflow, preflightInput]);

  const preflightStatus = visiblePreflight?.result?.status;
  const preflightMessage = isCheckingWorkflow
    ? t("autofight.preflightChecking")
    : preflightStatus === "verified"
      ? t("autofight.preflightVerified")
      : preflightStatus === "invalid"
        ? t("autofight.preflightInvalid")
        : preflightStatus === "unavailable"
          ? t("autofight.preflightUnavailable")
          : preflightStatus === "failed"
            ? t("autofight.preflightFailed")
            : null;

  // Live Contract A observation from backend WebsocketStore.
  const exactLiveObs = useAutoFightRuntimeStore(
    (s) =>
      s.observations[
        runtimeStoreKey(effectiveProfileId, activeWorkflow?.id ?? selection.id)
      ]
  );
  const profileLatestObs = useAutoFightRuntimeStore((s) => {
    const latestKey = s.latestKeyByProfile[effectiveProfileId];
    return latestKey ? s.observations[latestKey] : undefined;
  });
  const liveObservation =
    exactLiveObs ??
    (profileLatestObs?.visual.status === "running" ? profileLatestObs : undefined);

  const activeSimScenario = useMemo(
    () =>
      SAMPLE_SIMULATION_SCENARIOS.find((s) => s.id === simScenarioId) ??
      SAMPLE_SIMULATION_SCENARIOS[0],
    [simScenarioId]
  );

  // Advance offline simulation timer when playing on the sample workflow.
  useEffect(() => {
    if (!simPlaying || selection.source !== "sample") return;
    if (simStepIndex >= activeSimScenario.events.length) {
      setSimPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      const ev = activeSimScenario.events[simStepIndex];
      if (ev) {
        setSimObservation((prev) => runtimeObservationReducer(prev, ev));
        setSimStepIndex((idx) => idx + 1);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [activeSimScenario, selection.source, simPlaying, simStepIndex]);

  const resetSimulation = useCallback(
    (nextScenarioId = simScenarioId) => {
      setSimPlaying(false);
      setSimStepIndex(0);
      setSimScenarioId(nextScenarioId);
      setSimObservation(
        createRuntimeObservationState("demo-simulation", SAMPLE_WORKFLOW_ID)
      );
    },
    [simScenarioId]
  );

  const stepSimulation = useCallback(() => {
    setSimPlaying(false);
    const ev = activeSimScenario.events[simStepIndex];
    if (!ev) return;
    setSimObservation((prev) => runtimeObservationReducer(prev, ev));
    setSimStepIndex((idx) => idx + 1);
  }, [activeSimScenario, simStepIndex]);

  const effectiveObservation =
    liveObservation ?? (selection.source === "sample" ? simObservation : undefined);
  const effectiveRuntimeState = effectiveObservation?.visual ?? INITIAL_RUNTIME_STATE;

  const handleOpenDetail = useCallback((resource: DetailResourceRef) => {
    setTabsState((prev) => openDetailTab(prev, resource));
    setInspectorOpen(true);
  }, []);

  const handleSaveWorkflow = useCallback(async () => {
    const targetSlug =
      selection.source === "sample" ? "hovercraft_insane_demo" : selection.id;
    const outcome = await saveToDisk({
      targetSlug,
      name: activeWorkflow?.name ?? targetSlug,
    });
    if (outcome.ok) {
      setLoadedLocalDoc({
        slug: outcome.slug,
        name: activeWorkflow?.name ?? outcome.slug,
        rawJsonText: useAutoFightAuthoringStore.getState().rawJson,
        sha256: outcome.sha256,
      });
      setSelection({ source: "local", id: outcome.slug });
      void refreshLocalList();
      toast.success(t("autofight.saveSuccess", { slug: outcome.slug }));
    } else if (outcome.conflict) {
      toast.error(t("autofight.conflictTitle"));
    } else {
      toast.error(t("autofight.saveFailed"), {
        description: outcome.errorMessage,
      });
    }
  }, [activeWorkflow?.name, refreshLocalList, saveToDisk, selection, t]);

  const handleImportFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setLoadingDoc(false);
      const revision = ++selectionRevision.current;
      try {
        const rawJsonText = await file.text();
        const sha256 = await computeTextSha256Hex(rawJsonText);
        if (revision !== selectionRevision.current) return;
        const slug = file.name.replace(/\.json$/i, "") || "imported-workflow";
        upsertUploadedWorkflow({
          id: slug,
          filename: file.name,
          rawJsonText,
          sha256,
        });
        setCenterTab("graph");
        setSelection({ source: "uploaded", id: slug });
        await openAuthoringDocument({
          slug,
          sourceKind: "uploaded",
          rawJson: rawJsonText,
          diskSha256: null,
          sha256,
        });
        setTabsState(createDetailTabsState());
      } catch (error) {
        toast.error(t("autofight.loadFailed"), {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [openAuthoringDocument, t, upsertUploadedWorkflow]
  );

  const normalizedSearch = resourceSearch.trim().toLocaleLowerCase();
  const filteredStates = useMemo(() => {
    if (!activeWorkflow) return [];
    return Object.values(activeWorkflow.states).filter(
      (st) =>
        !normalizedSearch ||
        st.name.toLocaleLowerCase().includes(normalizedSearch) ||
        st.summary.toLocaleLowerCase().includes(normalizedSearch)
    );
  }, [activeWorkflow, normalizedSearch]);

  const filteredActions = useMemo(() => {
    if (!activeWorkflow) return [];
    return Object.values(activeWorkflow.actions).filter(
      (act) =>
        !normalizedSearch ||
        act.name.toLocaleLowerCase().includes(normalizedSearch) ||
        act.summary.toLocaleLowerCase().includes(normalizedSearch)
    );
  }, [activeWorkflow, normalizedSearch]);

  const filteredConditions = useMemo(() => {
    if (!activeWorkflow) return [];
    return Object.values(activeWorkflow.conditions).filter(
      (cond) =>
        !normalizedSearch ||
        cond.name.toLocaleLowerCase().includes(normalizedSearch) ||
        cond.expression.toLocaleLowerCase().includes(normalizedSearch)
    );
  }, [activeWorkflow, normalizedSearch]);

  if (raidSubMode === "annotation") {
    return (
      <React.Suspense
        fallback={
          <div className="auto-fight-workspace flex h-full min-h-[540px] min-w-0 flex-1 items-center justify-center rounded-xl border border-border bg-card p-8 text-xs text-muted-foreground">
            {t("autofight.annotation.loadingWorkbench")}
          </div>
        }
      >
        <LazyAnnotationWorkbench onSwitchToWorkflows={() => setRaidSubMode("workflow")} />
      </React.Suspense>
    );
  }

  return (
    <div
      className={`auto-fight-workspace flex h-full min-h-[540px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card text-foreground ${
        isDragOver ? "border-sky-500 ring-2 ring-sky-500/30" : "border-border"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleImportFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          void handleImportFile(file);
          e.target.value = "";
        }}
      />

      {/* Top Workbench Command Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-secondary/70 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-label={
              railOpen ? t("autofight.collapseSidebar") : t("autofight.expandSidebar")
            }
            onClick={() => setRailOpen((v) => !v)}
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {railOpen ? (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            )}
          </button>
          <GitBranch className="size-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="flex items-center gap-1.5 truncate text-sm font-semibold">
              <span className="truncate">
                {activeWorkflow?.name ?? t("autofight.title")}
              </span>
              {isDirty ? (
                <span
                  aria-label={t("autofight.unsavedChangesBadge")}
                  className="size-2 shrink-0 rounded-full bg-amber-500"
                />
              ) : null}
            </h1>
            <p className="truncate text-[11px] text-muted-foreground">
              {activeWorkflow
                ? t("autofight.resourceCounts", {
                    states: Object.keys(activeWorkflow.states).length,
                    actions: Object.keys(activeWorkflow.actions).length,
                    conditions: Object.keys(activeWorkflow.conditions).length,
                  })
                : t("autofight.subtitle")}
            </p>
          </div>

          {effectiveRuntimeState.status !== "idle" ? (
            <span
              className={`ml-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                effectiveRuntimeState.status === "running"
                  ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                  : effectiveRuntimeState.status === "completed"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : effectiveRuntimeState.status === "failed"
                      ? "bg-destructive/15 text-destructive"
                      : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
              }`}
            >
              <Activity className="size-3" aria-hidden="true" />
              <span>
                {effectiveRuntimeState.activeStateId
                  ? `${effectiveRuntimeState.status}: ${effectiveRuntimeState.activeStateId}`
                  : effectiveRuntimeState.status}
              </span>
            </span>
          ) : null}
        </div>

        {/* Center View Mode Switcher & Authoring Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRaidSubMode("annotation")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
          >
            <Database className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.annotation.openAnnotatorBtn")}</span>
          </button>

          <div className="flex items-center rounded-lg border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setCenterTab("graph")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                centerTab === "graph"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("autofight.tabGraph")}
            </button>
            <button
              type="button"
              onClick={() => setCenterTab("events")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                centerTab === "events"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("autofight.tabEvents")} (
              {effectiveObservation?.events.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setCenterTab("diagnostics")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                centerTab === "diagnostics"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {errorCount > 0 ? (
                <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />
              ) : null}
              <span>
                {t("autofight.tabDiagnostics")} ({parseOutcome ? diagnostics.length : "…"})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCenterTab("hub")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                centerTab === "hub"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Globe className="size-3.5 text-sky-500" aria-hidden="true" />
              <span>{t("autofight.tabHub")}</span>
            </button>
          </div>

          {centerTab === "graph" ? (
            <>
              <div className="flex items-center rounded-lg border border-border bg-background p-0.5">
                <button
                  type="button"
                  aria-label={t("autofight.layoutHorizontal")}
                  aria-pressed={direction === "left-to-right"}
                  onClick={() => setDirection("left-to-right")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
                    direction === "left-to-right"
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                  <span>{t("autofight.layoutLrShort")}</span>
                </button>
                <button
                  type="button"
                  aria-label={t("autofight.layoutVertical")}
                  aria-pressed={direction === "top-to-bottom"}
                  onClick={() => setDirection("top-to-bottom")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
                    direction === "top-to-bottom"
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ArrowDown className="size-3.5" aria-hidden="true" />
                  <span>{t("autofight.layoutTbShort")}</span>
                </button>
              </div>

              <button
                type="button"
                aria-label={t("autofight.fitView")}
                onClick={() => void graphRef.current?.fitView()}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
              >
                <Maximize2 className="size-3.5" aria-hidden="true" />
                <span>{t("autofight.fitView")}</span>
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs">
                <input
                  type="checkbox"
                  checked={followActive}
                  onChange={(e) => setFollowActive(e.target.checked)}
                  className="size-3.5 accent-sky-500"
                />
                <span>{t("autofight.followActive")}</span>
              </label>
            </>
          ) : null}

          {/* Undo / Redo / Save / MCP Single-Writer Lease Group */}
          <div className="flex items-center rounded-lg border border-border bg-background p-0.5">
            <button
              type="button"
              aria-label={t("autofight.undoBtn")}
              disabled={undoStack.length === 0 || writerLease === "mcp"}
              onClick={() => undoEdit()}
              className="rounded-md p-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t("autofight.redoBtn")}
              disabled={redoStack.length === 0 || writerLease === "mcp"}
              onClick={() => redoEdit()}
              className="rounded-md p-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Redo2 className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={authoringBusy || writerLease === "mcp"}
              onClick={() => void handleSaveWorkflow()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40"
            >
              <Save className="size-3.5" aria-hidden="true" />
              <span>{t("autofight.saveBtn")}</span>
            </button>
          </div>

          <button
            type="button"
            aria-pressed={writerLease === "mcp"}
            onClick={() => toggleMcpMode(writerLease !== "mcp")}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
              writerLease === "mcp"
                ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-border bg-background text-foreground hover:bg-accent"
            }`}
          >
            <Bot className="size-3.5" aria-hidden="true" />
            <span>
              {writerLease === "mcp"
                ? t("autofight.mcpLeaseActiveBtn")
                : t("autofight.mcpLeaseToggleBtn")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
          >
            <Upload className="size-3.5" aria-hidden="true" />
            <span>{t("autofight.importJson")}</span>
          </button>

          {!inspectorOpen && centerTab !== "hub" ? (
            <button
              type="button"
              aria-label={t("autofight.showInspector")}
              onClick={() => setInspectorOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
            >
              <PanelRightOpen className="size-3.5" aria-hidden="true" />
              <span>{t("autofight.showInspector")}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Unsaved Draft Guard Prompt before switching Writer Lease to `--mcp` */}
      {dirtyMcpPrompt ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{t("autofight.mcpDirtyPromptMessage")}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await handleSaveWorkflow();
                if (!isAuthoringDraftDirty(useAutoFightAuthoringStore.getState())) {
                  toggleMcpMode(true);
                }
              }}
              className="rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-500"
            >
              {t("autofight.mcpSaveAndEnable")}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (selection.source === "local") {
                  await reloadFromDisk();
                } else {
                  discardDraftChanges();
                }
                toggleMcpMode(true);
              }}
              className="rounded-md border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-accent"
            >
              {t("autofight.mcpDiscardAndEnable")}
            </button>
            <button
              type="button"
              onClick={dismissDirtyMcpPrompt}
              className="rounded-md px-2 py-1 text-muted-foreground hover:text-foreground"
            >
              {t("autofight.cancelBtn")}
            </button>
          </div>
        </div>
      ) : null}

      {/* 409 REVISION_CONFLICT Banner */}
      {conflictState ? (
        <div
          role="alert"
          className="space-y-2 border-b border-destructive/40 bg-destructive/10 px-3 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-destructive">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("autofight.conflictTitle")}</span>
              {conflictState.currentDiskSha256 ? (
                <code className="font-mono text-[11px]">
                  {conflictState.currentDiskSha256.slice(0, 12)}
                </code>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void compareConflictWithDisk()}
                className="rounded-md border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-accent"
              >
                {t("autofight.conflictCompareBtn")}
              </button>
              <button
                type="button"
                onClick={() => void reloadFromDisk()}
                className="rounded-md bg-destructive px-2.5 py-1 font-semibold text-white hover:bg-destructive/90"
              >
                {t("autofight.conflictReloadBtn")}
              </button>
              <button
                type="button"
                onClick={dismissConflict}
                className="rounded-md px-2 py-1 text-muted-foreground hover:text-foreground"
              >
                {t("autofight.cancelBtn")}
              </button>
            </div>
          </div>

          {conflictState.diff && conflictState.diff.length > 0 ? (
            <div className="max-h-32 space-y-1 overflow-y-auto rounded border border-border bg-background/80 p-2 font-mono text-[11px]">
              {conflictState.diff.map((entry, idx) => (
                <div key={`${entry.element_kind}:${entry.element_id}:${idx}`}>
                  [{entry.change_kind}] {entry.element_kind}:{entry.element_id}
                  {entry.field ? `.${entry.field}` : ""}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Optional Demo Simulation Strip (shown on built-in sample when no live run is active) */}
      {selection.source === "sample" && !liveObservation && centerTab !== "hub" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/70 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="size-3.5 text-amber-500" aria-hidden="true" />
            <span className="font-medium text-muted-foreground">
              {t("autofight.simulationLabel")}:
            </span>
            <select
              aria-label={t("autofight.simulationScenario")}
              value={simScenarioId}
              onChange={(e) =>
                resetSimulation(e.target.value as SampleSimulationScenario["id"])
              }
              className="h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground"
            >
              <option value="condition-path">{t("autofight.scenarioCondition")}</option>
              <option value="default-path">{t("autofight.scenarioDefault")}</option>
              <option value="action-fail-path">{t("autofight.scenarioActionFail")}</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            {simPlaying ? (
              <button
                type="button"
                onClick={() => {
                  setSimPlaying(false);
                  setSimObservation((prev) =>
                    runtimeObservationReducer(prev, { type: "run-paused" })
                  );
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 hover:bg-accent"
              >
                <Pause className="size-3" aria-hidden="true" />
                <span>{t("autofight.simPause")}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={simStepIndex >= activeSimScenario.events.length}
                onClick={() => {
                  if (simObservation.visual.status === "paused") {
                    setSimObservation((prev) =>
                      runtimeObservationReducer(prev, { type: "run-resumed" })
                    );
                  }
                  setSimPlaying(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 hover:bg-accent disabled:opacity-50"
              >
                <Play className="size-3" aria-hidden="true" />
                <span>{t("autofight.simPlay")}</span>
              </button>
            )}
            <button
              type="button"
              disabled={simStepIndex >= activeSimScenario.events.length}
              onClick={stepSimulation}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 hover:bg-accent disabled:opacity-50"
            >
              <SkipForward className="size-3" aria-hidden="true" />
              <span>{t("autofight.simStep")}</span>
            </button>
            <button
              type="button"
              onClick={() => resetSimulation()}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 hover:bg-accent"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>{t("autofight.simReset")}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Main 3-Pane Body */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        {/* Left Workflow & Resource Rail */}
        {railOpen ? (
          <aside className="flex max-h-60 w-full shrink-0 flex-col border-b border-border bg-surface-secondary/35 lg:max-h-none lg:w-64 lg:border-r lg:border-b-0">
            <div className="space-y-2 border-b border-border p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {t("autofight.workflowSources")}
                </span>
                <button
                  type="button"
                  aria-label={t("autofight.refreshLocal")}
                  onClick={() => void refreshLocalList()}
                  disabled={loadingList}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                  <RefreshCw
                    className={`size-3.5 ${loadingList ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              <div className="max-h-36 space-y-1 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    setSelection({ source: "sample", id: SAMPLE_WORKFLOW_ID });
                    setTabsState(createDetailTabsState());
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                    selection.source === "sample"
                      ? "bg-secondary font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <Sparkles className="size-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                  <span className="truncate">{t("autofight.builtinDemo")}</span>
                </button>

                {uploadedWorkflows.map((item) => (
                  <button
                    key={`up:${item.id}`}
                    type="button"
                    onClick={() => {
                      setSelection({ source: "uploaded", id: item.id });
                      void openAuthoringDocument({
                        slug: item.id,
                        sourceKind: "uploaded",
                        rawJson: item.rawJsonText,
                        diskSha256: null,
                        sha256: item.sha256,
                      });
                      setTabsState(createDetailTabsState());
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      selection.source === "uploaded" && selection.id === item.id
                        ? "bg-secondary font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    <FileCode2 className="size-3.5 shrink-0 text-sky-500" aria-hidden="true" />
                    <span className="truncate">{item.filename}</span>
                  </button>
                ))}

                {localList.map((item) => (
                  <div
                    key={`loc:${item.slug}`}
                    className={`group flex w-full items-center gap-1 rounded-lg transition-colors ${
                      selection.source === "local" && selection.id === item.slug
                        ? "bg-secondary font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void selectLocalWorkflow(item.slug)}
                      className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs"
                    >
                      <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`${t("common.delete")} ${item.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleDeleteLocalWorkflow(item);
                      }}
                      className="mr-1 shrink-0 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}

                {localList.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-muted-foreground">
                    {localOffline
                      ? t("autofight.localOfflineHint")
                      : t("autofight.localEmptyHint")}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Searchable Resource Index inside Active Workflow */}
            <div className="flex min-h-0 flex-1 flex-col p-2.5">
              <input
                type="search"
                value={resourceSearch}
                onChange={(e) => setResourceSearch(e.target.value)}
                placeholder={t("autofight.filterResources")}
                aria-label={t("autofight.filterResources")}
                className="mb-2 h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground"
              />
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
                <div>
                  <div className="mb-1 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                    {t("autofight.sectionStates")} ({filteredStates.length})
                  </div>
                  <div className="space-y-0.5">
                    {filteredStates.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          handleOpenDetail({ kind: "state", id: st.id, name: st.name })
                        }
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <GitBranch className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{st.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                    {t("autofight.sectionActions")} ({filteredActions.length})
                  </div>
                  <div className="space-y-0.5">
                    {filteredActions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() =>
                          handleOpenDetail({ kind: "action", id: act.id, name: act.name })
                        }
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Zap className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{act.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                    {t("autofight.sectionConditions")} ({filteredConditions.length})
                  </div>
                  <div className="space-y-0.5">
                    {filteredConditions.map((cond) => (
                      <button
                        key={cond.id}
                        type="button"
                        onClick={() =>
                          handleOpenDetail({
                            kind: "condition",
                            id: cond.id,
                            name: cond.name,
                          })
                        }
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Activity className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{cond.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        ) : null}

        {/* Center Canvas / Events / Diagnostics / Hub Market Surface */}
        <section className="flex min-h-[340px] min-w-0 flex-1 flex-col">
          {centerTab === "hub" ? (
            <HubPanel
              activeWorkflowName={activeWorkflow?.name ?? selection.id}
              activeWorkflowSlug={selection.id}
              activeRawJson={rawJson ?? ""}
              localContractInfo={contractInfo}
              onImportedLocalWorkflow={async (slug) => {
                await refreshLocalList();
                await selectLocalWorkflow(slug);
                setCenterTab("graph");
              }}
            />
          ) : loadingDoc || (axisInput && !parseOutcome) ? (
            <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground">
              {t("autofight.loadingWorkflow")}
            </div>
          ) : !axisInput ? (
            <div role="status" className="p-4 text-sm">{t("autofight.loadFailed")}</div>
          ) : centerTab === "diagnostics" || !activeWorkflow ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center border-b border-border p-3">
                <button
                  type="button"
                  onClick={() => void handlePreflightWorkflow()}
                  disabled={!preflightInput || isCheckingWorkflow}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent disabled:opacity-40"
                >
                  <AlertCircle className="size-3.5" aria-hidden="true" />
                  <span>{t("autofight.preflightBtn")}</span>
                </button>
              </div>
              {preflightMessage && visiblePreflight ? (
                <div role="status" className="border-b border-border bg-muted/40 p-3 text-xs">
                  <p className="font-semibold">{preflightMessage}</p>
                  <p className="text-muted-foreground">
                    {t("autofight.preflightTarget", {
                      server: visiblePreflight.input.server,
                      language: visiblePreflight.input.language,
                    })}
                  </p>
                  {visiblePreflight.result?.detail ? (
                    <p className="break-words text-muted-foreground">
                      {visiblePreflight.result.detail}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {!visiblePreflight ||
              (visiblePreflight.result?.diagnostics.length ?? diagnostics.length) > 0 ? (
                <DiagnosticsPanel
                  diagnostics={visiblePreflight?.result?.diagnostics ?? diagnostics}
                  workflow={activeWorkflow}
                  onOpenDetail={(target) => {
                    handleOpenDetail(target);
                    if (activeWorkflow) setCenterTab("graph");
                  }}
                />
              ) : null}
            </div>
          ) : centerTab === "events" ? (
            <div className="h-full min-h-0 overflow-y-auto p-4">
              {!effectiveObservation || effectiveObservation.events.length === 0 ? (
                <div className="flex h-full min-h-40 items-center justify-center text-xs text-muted-foreground">
                  {t("autofight.noRuntimeEvents")}
                </div>
              ) : (
                <ol className="mx-auto max-w-4xl space-y-1.5 font-mono text-xs">
                  {effectiveObservation.events.map((item) => (
                    <li
                      key={`${item.sequence}:${item.event.type}`}
                      className="flex items-center gap-3 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2"
                    >
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        #{item.sequence}
                      </span>
                      <span className="min-w-0 flex-1 break-all text-foreground">
                        {describeRuntimeEvent(item.event)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : (
            <StateGraph
              ref={graphRef}
              workflow={activeWorkflow}
              direction={direction}
              runtimeState={effectiveRuntimeState}
              followActiveState={followActive}
              onOpenDetail={handleOpenDetail}
            />
          )}
        </section>

        {/* Right Resizable Inspector Dock */}
        {inspectorOpen && activeWorkflow && centerTab !== "hub" ? (
          <DetailDock
            workflow={activeWorkflow}
            tabsState={tabsState}
            onActivate={(key) => setTabsState((prev) => activateDetailTab(prev, key))}
            onPin={(key) => setTabsState((prev) => pinDetailTab(prev, key))}
            onClose={(key) => setTabsState((prev) => closeDetailTab(prev, key))}
            onCollapse={() => setInspectorOpen(false)}
            onOpenDetail={handleOpenDetail}
          />
        ) : null}
      </div>
    </div>
  );
};

export default AutoFightPage;
