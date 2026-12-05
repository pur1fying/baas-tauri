import React, { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Activity, ExternalLink, RefreshCw } from "lucide-react";

import {
  ConfigurationGroup,
  ConfigurationInput,
  ConfigurationRow,
  ConfigurationSelect,
  ConfigurationToggle,
} from "@/components/configuration/ConfigurationControls";
import {
  listLocalWorkflows,
  type LocalWorkflowSummary,
} from "@/features/auto-fight/api/localWorkflows";
import { serverMap } from "@/shared/GlobalUtilities";
import { useAppTranslation } from "@/shared/useAppTranslation";
import { useConfigurationDraft } from "@/shared/useConfigurationDraft";
import { useAutoFightRuntimeStore } from "@/store/useAutoFightRuntimeStore";
import {
  DEFAULT_DEMO_WORKFLOW_ID,
  useAutoFightWorkbenchStore,
} from "@/store/useAutoFightWorkbenchStore";
import { useWebSocketStore } from "@/store/WebsocketStore";
import type { PageKey } from "@/types/app";

interface TacticalConfigProps {
  profileId?: string;
  onClose: () => void;
  setActivePage?: Dispatch<SetStateAction<PageKey>>;
}

const ALL_RAID_DIFFICULTIES = [
  "NORMAL",
  "HARD",
  "VERYHARD",
  "HARDCORE",
  "EXTREME",
  "INSANE",
  "TORMENT",
  "LUNATIC",
] as const;

function sanitizeWorkflowMap(raw: unknown): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === "string" && val.trim()) {
      out[key.toUpperCase()] = val.trim();
    }
  }
  return out;
}

const TacticalConfig: React.FC<TacticalConfigProps> = ({ profileId, setActivePage }) => {
  const { t } = useAppTranslation();
  const settings = useWebSocketStore((state) => state.configStore[profileId!] ?? {});
  const staticConfig = useWebSocketStore((state) => state.staticStore ?? {});

  const initial = useMemo(
    () => ({
      totalForceFightMode: String(settings.totalForceFightMode ?? "manual_only"),
      totalForceFightDifficulty: String(settings.totalForceFightDifficulty ?? "NORMAL"),
      totalForceFightManualDifficulty: String(
        settings.totalForceFightManualDifficulty ?? "INSANE"
      ),
      totalForceFightReserveTickets: Number(settings.totalForceFightReserveTickets ?? 1),
      totalForceFightUnfinishedAction: String(
        settings.totalForceFightUnfinishedAction ?? "pause"
      ),
      totalForceFightCollectAccumulatedReward: Boolean(
        settings.totalForceFightCollectAccumulatedReward ?? true
      ),
      totalForceFightCollectSeasonReward: Boolean(
        settings.totalForceFightCollectSeasonReward ?? true
      ),
      totalForceFightFormation: String(settings.totalForceFightFormation ?? "1"),
      totalForceFightAutoFight: Boolean(settings.totalForceFightAutoFight ?? true),
      totalForceFightEnableSweep: Boolean(settings.totalForceFightEnableSweep ?? true),
      totalForceFightExecutionBackend: String(
        settings.totalForceFightExecutionBackend ?? "ingame_auto"
      ),
      totalForceFightWorkflowMap: sanitizeWorkflowMap(settings.totalForceFightWorkflowMap),
      totalForceFightBattleTimeoutSec: Number(
        settings.totalForceFightBattleTimeoutSec ?? 900
      ),
      cppAutoFightUseGpu: Boolean(settings.cppAutoFightUseGpu ?? true),
    }),
    [settings]
  );

  const [draft, setDraft] = useConfigurationDraft(profileId!, "tactical", initial);

  const [localWorkflows, setLocalWorkflows] = useState<readonly LocalWorkflowSummary[]>([]);
  const [loadingWorkflows, setLoadingWorkflows] = useState(false);

  const refreshWorkflows = useCallback(async () => {
    setLoadingWorkflows(true);
    try {
      const result = await listLocalWorkflows();
      setLocalWorkflows(result.items);
    } finally {
      setLoadingWorkflows(false);
    }
  }, []);

  useEffect(() => {
    if (draft.totalForceFightExecutionBackend === "cpp_workflow") {
      void refreshWorkflows();
    }
  }, [draft.totalForceFightExecutionBackend, refreshWorkflows]);

  const staticDiffs = (staticConfig.total_assault_difficulties?.[
    serverMap[settings.server]
  ] ?? []) as string[];

  const difficultyList = useMemo(
    () =>
      [
        ...new Set([
          ...staticDiffs.map((d) => d.toUpperCase()),
          ...ALL_RAID_DIFFICULTIES,
          ...(draft.totalForceFightDifficulty
            ? [draft.totalForceFightDifficulty.toUpperCase()]
            : []),
          ...(draft.totalForceFightManualDifficulty
            ? [draft.totalForceFightManualDifficulty.toUpperCase()]
            : []),
        ]),
      ].filter(Boolean),
    [
      draft.totalForceFightDifficulty,
      draft.totalForceFightManualDifficulty,
      staticDiffs,
    ]
  );

  const difficultyLabels: Record<string, string> = {
    NORMAL: t("configurationDifficulties.normal"),
    HARD: t("configurationDifficulties.hard"),
    VERYHARD: t("configurationDifficulties.veryHard"),
    HARDCORE: t("configurationDifficulties.hardcore"),
    EXTREME: t("configurationDifficulties.extreme"),
    INSANE: t("configurationDifficulties.insane"),
    TORMENT: t("configurationDifficulties.torment"),
    LUNATIC: t("configurationDifficulties.lunatic"),
  };

  const difficultyOptions = difficultyList.map((value) => ({
    value,
    label: difficultyLabels[value] ?? value,
  }));

  const modeOptions = [
    { value: "manual_only", label: t("tactical.modeManualOnly") },
    { value: "auto", label: t("tactical.modeAuto") },
    { value: "manual_high", label: t("tactical.modeManualHigh") },
  ];

  const unfinishedOptions = [
    { value: "pause", label: t("tactical.unfinishedPause") },
    { value: "cancel", label: t("tactical.unfinishedCancel") },
  ];

  const formationOptions = ["1", "2", "3", "4"].map((num) => ({
    value: num,
    label: `#${num}`,
  }));

  const backendOptions = [
    { value: "ingame_auto", label: t("tactical.backendIngameAuto") },
    { value: "cpp_workflow", label: t("tactical.backendCppWorkflow") },
  ];

  const openWorkbench = useCallback(
    (slug?: string | null) => {
      useAutoFightWorkbenchStore.getState().requestOpenWorkflow(slug ?? null);
      setActivePage?.("autofight");
    },
    [setActivePage]
  );

  const liveObservation = useAutoFightRuntimeStore((state) => {
    const pid = profileId ?? "default";
    const key = state.latestKeyByProfile[pid];
    return key ? state.observations[key] : undefined;
  });

  const setDifficultyWorkflow = (difficulty: string, slug: string) => {
    setDraft((prev) => {
      const nextMap = { ...prev.totalForceFightWorkflowMap };
      if (!slug || slug === "__none__") {
        delete nextMap[difficulty];
      } else {
        nextMap[difficulty] = slug;
      }
      return { ...prev, totalForceFightWorkflowMap: nextMap };
    });
  };

  return (
    <div className="space-y-4">
      {/* Live Current Battle State Indicator */}
      {liveObservation && liveObservation.visual.status !== "idle" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/35 bg-sky-500/10 p-3.5 text-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            <Activity className="size-4 shrink-0 text-sky-500" aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-semibold text-foreground">
                {t("tactical.liveBattleTitle")} · {liveObservation.workflowId}
              </div>
              <div className="truncate text-muted-foreground">
                {liveObservation.visual.activeStateId
                  ? t("tactical.liveActiveState", {
                      state: liveObservation.visual.activeStateId,
                      status: liveObservation.visual.status,
                    })
                  : liveObservation.visual.status}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openWorkbench(liveObservation.workflowId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
          >
            <span>{t("tactical.openWorkbench")}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <ConfigurationGroup title={t("tactical")}>
        <ConfigurationSelect
          label={t("tactical.mode")}
          description={t("tactical.modeDescription")}
          value={draft.totalForceFightMode}
          onChange={(value) => setDraft((prev) => ({ ...prev, totalForceFightMode: value }))}
          options={modeOptions}
        />

        {draft.totalForceFightMode !== "manual_only" ? (
          <ConfigurationSelect
            label={t("tactical.hardLevel")}
            description={t("configurationHelp.tacticalDifficulty")}
            value={draft.totalForceFightDifficulty}
            onChange={(value) =>
              setDraft((prev) => ({ ...prev, totalForceFightDifficulty: value }))
            }
            options={difficultyOptions}
          />
        ) : null}

        {draft.totalForceFightMode === "manual_high" ? (
          <>
            <ConfigurationSelect
              label={t("tactical.manualHighLevel")}
              description={t("tactical.manualHighDescription")}
              value={draft.totalForceFightManualDifficulty}
              onChange={(value) =>
                setDraft((prev) => ({ ...prev, totalForceFightManualDifficulty: value }))
              }
              options={difficultyOptions}
            />
            <ConfigurationInput
              type="number"
              min={0}
              max={30}
              label={t("tactical.reserveTickets")}
              description={t("tactical.reserveTicketsDescription")}
              value={String(draft.totalForceFightReserveTickets)}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                setDraft((prev) => ({
                  ...prev,
                  totalForceFightReserveTickets: Number.isFinite(parsed)
                    ? Math.max(0, Math.min(30, parsed))
                    : 0,
                }));
              }}
            />
          </>
        ) : null}

        <ConfigurationSelect
          label={t("tactical.preferredFormation")}
          description={t("tactical.preferredFormationDescription")}
          value={draft.totalForceFightFormation}
          onChange={(value) =>
            setDraft((prev) => ({ ...prev, totalForceFightFormation: value }))
          }
          options={formationOptions}
        />

        <ConfigurationSelect
          label={t("tactical.unfinishedAction")}
          description={t("tactical.unfinishedActionDescription")}
          value={draft.totalForceFightUnfinishedAction}
          onChange={(value) =>
            setDraft((prev) => ({ ...prev, totalForceFightUnfinishedAction: value }))
          }
          options={unfinishedOptions}
        />

        <ConfigurationToggle
          label={t("tactical.enableAutoBattle")}
          description={t("tactical.enableAutoBattleDescription")}
          checked={draft.totalForceFightAutoFight}
          onChange={(checked) =>
            setDraft((prev) => ({ ...prev, totalForceFightAutoFight: checked }))
          }
        />

        <ConfigurationToggle
          label={t("tactical.enableSweep")}
          description={t("tactical.enableSweepDescription")}
          checked={draft.totalForceFightEnableSweep}
          onChange={(checked) =>
            setDraft((prev) => ({ ...prev, totalForceFightEnableSweep: checked }))
          }
        />

        <ConfigurationToggle
          label={t("tactical.collectAccumulatedReward")}
          checked={draft.totalForceFightCollectAccumulatedReward}
          onChange={(checked) =>
            setDraft((prev) => ({
              ...prev,
              totalForceFightCollectAccumulatedReward: checked,
            }))
          }
        />

        <ConfigurationToggle
          label={t("tactical.collectSeasonReward")}
          checked={draft.totalForceFightCollectSeasonReward}
          onChange={(checked) =>
            setDraft((prev) => ({ ...prev, totalForceFightCollectSeasonReward: checked }))
          }
        />
      </ConfigurationGroup>

      <ConfigurationGroup title={t("tactical.executionEngineGroup")}>
        <ConfigurationSelect
          label={t("tactical.executionBackend")}
          description={t("tactical.executionBackendDescription")}
          value={draft.totalForceFightExecutionBackend}
          onChange={(value) =>
            setDraft((prev) => ({ ...prev, totalForceFightExecutionBackend: value }))
          }
          options={backendOptions}
        />

        <ConfigurationRow
          label={t("tactical.workbenchEntryLabel")}
          description={t("tactical.workbenchEntryDescription")}
        >
          <button
            type="button"
            onClick={() => openWorkbench(DEFAULT_DEMO_WORKFLOW_ID)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
          >
            <span>{t("tactical.openWorkbench")}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </button>
        </ConfigurationRow>

        {draft.totalForceFightExecutionBackend === "cpp_workflow" ? (
          <>
            <ConfigurationToggle
              label={t("tactical.useGpu")}
              description={t("tactical.useGpuDescription")}
              checked={draft.cppAutoFightUseGpu}
              onChange={(checked) =>
                setDraft((prev) => ({ ...prev, cppAutoFightUseGpu: checked }))
              }
            />

            <ConfigurationInput
              type="number"
              min={60}
              max={3600}
              label={t("tactical.battleTimeoutSec")}
              description={t("tactical.battleTimeoutDescription")}
              value={String(draft.totalForceFightBattleTimeoutSec)}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                setDraft((prev) => ({
                  ...prev,
                  totalForceFightBattleTimeoutSec: Number.isFinite(parsed)
                    ? Math.max(60, Math.min(3600, parsed))
                    : 900,
                }));
              }}
            />

            <ConfigurationRow
              label={t("tactical.workflowBindingHeader")}
              description={t("tactical.workflowBindingDescription")}
            >
              <button
                type="button"
                aria-label={t("autofight.refreshLocal")}
                onClick={() => void refreshWorkflows()}
                disabled={loadingWorkflows}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
              >
                <RefreshCw
                  className={`size-3.5 ${loadingWorkflows ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{t("autofight.refreshLocal")}</span>
              </button>
            </ConfigurationRow>

            {difficultyList.map((diff) => {
              const boundSlug = draft.totalForceFightWorkflowMap[diff] ?? "";
              const selectOptions = [
                { value: "__none__", label: t("tactical.workflowUnbound") },
                ...localWorkflows.map((wf) => ({
                  value: wf.slug,
                  label: `${wf.name} (${wf.filename})`,
                })),
                ...(boundSlug && !localWorkflows.some((wf) => wf.slug === boundSlug)
                  ? [{ value: boundSlug, label: boundSlug }]
                  : []),
              ];

              return (
                <ConfigurationRow
                  key={diff}
                  label={difficultyLabels[diff] ?? diff}
                  description={
                    boundSlug
                      ? t("tactical.boundWorkflowFile", { slug: boundSlug })
                      : undefined
                  }
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={difficultyLabels[diff] ?? diff}
                      value={boundSlug || "__none__"}
                      onChange={(e) => setDifficultyWorkflow(diff, e.target.value)}
                      className="h-9 min-w-[180px] rounded-lg border border-input bg-background px-2.5 text-xs text-foreground"
                    >
                      {selectOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {boundSlug ? (
                      <button
                        type="button"
                        onClick={() => openWorkbench(boundSlug)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-foreground hover:bg-accent"
                      >
                        <span>{t("tactical.openWorkbench")}</span>
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </ConfigurationRow>
              );
            })}
          </>
        ) : null}
      </ConfigurationGroup>
    </div>
  );
};

export default TacticalConfig;
