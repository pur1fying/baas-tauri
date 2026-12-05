import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import {
  downloadAndImportHubVersion,
  HubIntegrityMismatchError,
  HubLocalPrecheckFailedError,
  HubPublishValidationError,
  publishWorkflowToHub,
  resolveDefaultHubBaseUrl,
  searchHubVersions,
  type HubCheckReport,
  type HubDifficulty,
  type HubGameMode,
  type HubLanguage,
  type HubServer,
  type HubTerrain,
  type HubVersionItem,
} from "@/features/auto-fight/api/hubClient";
import type { WasmContractInfo } from "@/features/auto-fight/wasm/wasmTypes";
import { useAppTranslation } from "@/shared/useAppTranslation";

interface HubPanelProps {
  readonly activeWorkflowName: string;
  readonly activeWorkflowSlug: string;
  readonly activeRawJson: string;
  readonly localContractInfo: WasmContractInfo | null;
  readonly onImportedLocalWorkflow: (slug: string) => Promise<void> | void;
}

function sanitizeSlugCandidate(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 80);
  return cleaned || "hub_workflow";
}

export function HubPanel({
  activeWorkflowName,
  activeWorkflowSlug,
  activeRawJson,
  localContractInfo,
  onImportedLocalWorkflow,
}: HubPanelProps) {
  const { t } = useAppTranslation();

  const serverOptions: readonly (readonly [HubServer, string])[] = [
    ["CN", t("autofight.hubServerCn")],
    ["JP", t("autofight.hubServerJp")],
    ["Global", t("autofight.hubServerGlobal")],
  ];
  const languageOptions: readonly (readonly [HubLanguage, string])[] = [
    ["zh-cn", t("autofight.hubLangZhCn")],
    ["ja-jp", t("autofight.hubLangJaJp")],
    ["en-us", t("autofight.hubLangEnUs")],
    ["zh-tw", t("autofight.hubLangZhTw")],
    ["ko-kr", t("autofight.hubLangKoKr")],
  ];
  const gameModeOptions: readonly (readonly [HubGameMode, string])[] = [
    ["total_assault", t("autofight.hubModeTotalAssault")],
    ["grand_assault", t("autofight.hubModeGrandAssault")],
    ["joint_firing_drill", t("autofight.hubModeDrill")],
    ["scrimmage", t("autofight.hubModeScrimmage")],
    ["mission", t("autofight.hubModeMission")],
    ["event", t("autofight.hubModeEvent")],
    ["tactical_challenge", t("autofight.hubModeArena")],
    ["final_restriction_release", t("autofight.hubModeFinalRestriction")],
  ];
  const difficultyOptions: readonly (readonly [HubDifficulty, string])[] = [
    ["NORMAL", t("configurationDifficulties.normal")],
    ["HARD", t("configurationDifficulties.hard")],
    ["VERYHARD", t("configurationDifficulties.veryHard")],
    ["HARDCORE", t("configurationDifficulties.hardcore")],
    ["EXTREME", t("configurationDifficulties.extreme")],
    ["INSANE", t("configurationDifficulties.insane")],
    ["TORMENT", t("configurationDifficulties.torment")],
    ["LUNATIC", t("configurationDifficulties.lunatic")],
    ["STAGE", t("autofight.hubDifficultyStage")],
  ];

  // Session-only Hub endpoint and PAT (never persisted to disk).
  const [hubBaseUrl, setHubBaseUrl] = useState(resolveDefaultHubBaseUrl);
  const [patToken, setPatToken] = useState("");
  const [publishExpanded, setPublishExpanded] = useState(false);

  // Search filter state.
  const [queryText, setQueryText] = useState("");
  const [serverFilter, setServerFilter] = useState<HubServer | "">("");
  const [languageFilter, setLanguageFilter] = useState<HubLanguage | "">("");
  const [gameModeFilter, setGameModeFilter] = useState<HubGameMode | "">("");
  const [difficultyFilter, setDifficultyFilter] = useState<HubDifficulty | "">("");
  const [terrainFilter, setTerrainFilter] = useState<HubTerrain>("");
  const [bossCodeFilter, setBossCodeFilter] = useState("");
  const [studentsFilter, setStudentsFilter] = useState("");

  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<readonly HubVersionItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [identityWarning, setIdentityWarning] = useState<{
    slug: string;
    remoteId: string;
    localId: string;
  } | null>(null);

  // Publish form state.
  const [pubProjectName, setPubProjectName] = useState(activeWorkflowName);
  const [pubProjectSlug, setPubProjectSlug] = useState(() =>
    sanitizeSlugCandidate(activeWorkflowSlug)
  );
  const [pubVersionLabel, setPubVersionLabel] = useState("v1.0.0");
  const [pubServer, setPubServer] = useState<HubServer>("CN");
  const [pubLanguage, setPubLanguage] = useState<HubLanguage>("zh-cn");
  const [pubGameMode, setPubGameMode] = useState<HubGameMode>("total_assault");
  const [pubBossCode, setPubBossCode] = useState("hovercraft");
  const [pubDifficulty, setPubDifficulty] = useState<HubDifficulty>("INSANE");
  const [pubTerrain, setPubTerrain] = useState<HubTerrain>("");
  const [pubRaidSeason, setPubRaidSeason] = useState("");
  const [pubReleaseNotes, setPubReleaseNotes] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishValidationReport, setPublishValidationReport] =
    useState<HubCheckReport | null>(null);
  const [publishedSuccessLabel, setPublishedSuccessLabel] = useState<string | null>(null);

  useEffect(() => {
    setPubProjectName(activeWorkflowName);
    setPubProjectSlug(sanitizeSlugCandidate(activeWorkflowSlug));
  }, [activeWorkflowName, activeWorkflowSlug]);

  const executeSearch = useCallback(async () => {
    setSearching(true);
    setSearchError(null);
    try {
      const response = await searchHubVersions(
        {
          q: queryText,
          server: serverFilter,
          language: languageFilter,
          game_mode: gameModeFilter,
          difficulty: difficultyFilter,
          terrain: terrainFilter,
          boss_code: bossCodeFilter,
          students: studentsFilter,
          limit: 20,
          offset: 0,
        },
        { hubBaseUrl }
      );
      setResults(response.items);
      setTotalCount(response.total);
    } catch (error) {
      setResults([]);
      setTotalCount(0);
      setSearchError(error instanceof Error ? error.message : String(error));
    } finally {
      setSearching(false);
    }
  }, [
    bossCodeFilter,
    difficultyFilter,
    gameModeFilter,
    hubBaseUrl,
    languageFilter,
    queryText,
    serverFilter,
    studentsFilter,
    terrainFilter,
  ]);

  useEffect(() => {
    void executeSearch();
  }, [executeSearch]);

  const handleImportVersion = async (item: HubVersionItem) => {
    setImportingId(item.version_id);
    setIdentityWarning(null);
    try {
      const targetSlug = sanitizeSlugCandidate(`${item.project_slug}_${item.version_label}`);
      const imported = await downloadAndImportHubVersion(
        {
          versionId: item.version_id,
          targetSlug,
          name: `${item.project_name} (${item.version_label})`,
          expectedSha256: item.axis_sha256,
          baasCppCommit: item.baas_cpp_commit,
          resourceIdentity: item.resource_identity,
          server: item.taxonomy.server,
          language: item.taxonomy.language,
          localContractInfo,
        },
        { hubBaseUrl }
      );

      if (imported.resourceIdentityMismatch) {
        setIdentityWarning({
          slug: imported.slug,
          remoteId: imported.remoteResourceIdentity,
          localId: imported.localResourceIdentity,
        });
        toast.warning(t("autofight.hubResourceMismatchWarning"));
      } else {
        toast.success(t("autofight.hubImportSuccess", { slug: imported.slug }));
      }
      await onImportedLocalWorkflow(imported.slug);
    } catch (error) {
      if (error instanceof HubIntegrityMismatchError) {
        toast.error(t("autofight.hubIntegrityError"), {
          description: error.message,
        });
      } else if (error instanceof HubLocalPrecheckFailedError) {
        toast.error(t("autofight.hubPrecheckError"), {
          description: error.diagnostics.map((d) => `${d.code} @ ${d.path}`).join("; "),
        });
      } else {
        toast.error(t("autofight.loadFailed"), {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      setImportingId(null);
    }
  };

  const handlePublish = async () => {
    if (!patToken.trim()) {
      toast.error(t("autofight.hubPatRequired"));
      return;
    }
    setPublishing(true);
    setPublishValidationReport(null);
    setPublishedSuccessLabel(null);
    try {
      const result = await publishWorkflowToHub(
        {
          pat: patToken,
          rawJsonText: activeRawJson,
          projectName: pubProjectName.trim() || activeWorkflowName,
          projectSlug: pubProjectSlug.trim() || undefined,
          versionLabel: pubVersionLabel.trim() || "v1.0.0",
          releaseNotes: pubReleaseNotes,
          taxonomy: {
            server: pubServer,
            language: pubLanguage,
            game_mode: pubGameMode,
            boss_code: pubBossCode.trim() || "boss",
            difficulty: pubDifficulty,
            terrain: pubTerrain,
            raid_season: pubRaidSeason.trim(),
          },
        },
        { hubBaseUrl }
      );
      setPublishedSuccessLabel(result.publishedVersion.version_label);
      toast.success(
        t("autofight.hubPublishSuccess", {
          version: result.publishedVersion.version_label,
        })
      );
      void executeSearch();
    } catch (error) {
      if (error instanceof HubPublishValidationError) {
        setPublishValidationReport(error.validationReport ?? null);
        toast.error(t("autofight.hubPublishValidationFailed"));
      } else {
        toast.error(t("autofight.hubPublishFailed"), {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto p-3 text-xs">
      {/* Top Hub Endpoint & Publish Toggle */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-secondary/50 p-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Globe className="size-4 shrink-0 text-sky-500" aria-hidden="true" />
          <span className="font-semibold text-foreground">{t("autofight.hubEndpointLabel")}</span>
          <input
            type="url"
            value={hubBaseUrl}
            onChange={(e) => setHubBaseUrl(e.target.value)}
            aria-label={t("autofight.hubEndpointLabel")}
            className="h-8 min-w-[200px] flex-1 rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground"
          />
          <button
            type="button"
            onClick={() => void executeSearch()}
            disabled={searching}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 font-medium hover:bg-accent disabled:opacity-50"
          >
            <RefreshCw
              className={`size-3.5 ${searching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{t("autofight.hubSearchBtn")}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPublishExpanded((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3 font-semibold text-white hover:bg-sky-500"
        >
          <Send className="size-3.5" aria-hidden="true" />
          <span>{t("autofight.hubTogglePublish")}</span>
        </button>
      </div>

      {/* Non-blocking Resource Identity Compatibility Warning */}
      {identityWarning ? (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="font-semibold">{t("autofight.hubResourceMismatchTitle")}</div>
            <p>{t("autofight.hubResourceMismatchWarning")}</p>
            <div className="font-mono text-[11px] opacity-85">
              {t("autofight.hubIdentityComparison", {
                remote: identityWarning.remoteId.slice(0, 12),
                local: identityWarning.localId.slice(0, 12),
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Collapsible Authenticated Publish Section */}
      {publishExpanded ? (
        <div className="mb-4 space-y-3 rounded-xl border border-sky-500/40 bg-surface-secondary/40 p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              {t("autofight.hubPublishHeading")}
            </h2>
            <span className="text-[11px] text-muted-foreground">
              {t("autofight.hubPatSessionNote")}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1 sm:col-span-2">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubPatLabel")}
              </div>
              <input
                type="password"
                value={patToken}
                onChange={(e) => setPatToken(e.target.value)}
                placeholder={t("autofight.hubPatPlaceholder")}
                aria-label={t("autofight.hubPatLabel")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubProjectNameLabel")}
              </div>
              <input
                type="text"
                value={pubProjectName}
                onChange={(e) => setPubProjectName(e.target.value)}
                aria-label={t("autofight.hubProjectNameLabel")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubVersionLabel")}
              </div>
              <input
                type="text"
                value={pubVersionLabel}
                onChange={(e) => setPubVersionLabel(e.target.value)}
                aria-label={t("autofight.hubVersionLabel")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterServer")}
              </div>
              <select
                value={pubServer}
                onChange={(e) => setPubServer(e.target.value as HubServer)}
                aria-label={t("autofight.hubFilterServer")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              >
                {serverOptions.map(([val, text]) => (
                  <option key={val} value={val}>
                    {text}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterLanguage")}
              </div>
              <select
                value={pubLanguage}
                onChange={(e) => setPubLanguage(e.target.value as HubLanguage)}
                aria-label={t("autofight.hubFilterLanguage")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              >
                {languageOptions.map(([val, text]) => (
                  <option key={val} value={val}>
                    {text}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterGameMode")}
              </div>
              <select
                value={pubGameMode}
                onChange={(e) => setPubGameMode(e.target.value as HubGameMode)}
                aria-label={t("autofight.hubFilterGameMode")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              >
                {gameModeOptions.map(([val, text]) => (
                  <option key={val} value={val}>
                    {text}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterDifficulty")}
              </div>
              <select
                value={pubDifficulty}
                onChange={(e) => setPubDifficulty(e.target.value as HubDifficulty)}
                aria-label={t("autofight.hubFilterDifficulty")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              >
                {difficultyOptions.map(([val, text]) => (
                  <option key={val} value={val}>
                    {text}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterBoss")}
              </div>
              <input
                type="text"
                value={pubBossCode}
                onChange={(e) => setPubBossCode(e.target.value)}
                aria-label={t("autofight.hubFilterBoss")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubFilterTerrain")}
              </div>
              <select
                value={pubTerrain}
                onChange={(e) => setPubTerrain(e.target.value as HubTerrain)}
                aria-label={t("autofight.hubFilterTerrain")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              >
                <option value="">{t("autofight.hubFilterAny")}</option>
                <option value="indoor">{t("autofight.hubTerrainIndoor")}</option>
                <option value="outdoor">{t("autofight.hubTerrainOutdoor")}</option>
                <option value="urban">{t("autofight.hubTerrainUrban")}</option>
              </select>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubSeasonLabel")}
              </div>
              <input
                type="text"
                value={pubRaidSeason}
                onChange={(e) => setPubRaidSeason(e.target.value)}
                aria-label={t("autofight.hubSeasonLabel")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("autofight.hubReleaseNotesLabel")}
              </div>
              <input
                type="text"
                value={pubReleaseNotes}
                onChange={(e) => setPubReleaseNotes(e.target.value)}
                aria-label={t("autofight.hubReleaseNotesLabel")}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {publishedSuccessLabel ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>
                  {t("autofight.hubPublishSuccess", { version: publishedSuccessLabel })}
                </span>
              </span>
            ) : (
              <span />
            )}

            <button
              type="button"
              disabled={publishing}
              onClick={() => void handlePublish()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-4 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Send className="size-3.5" aria-hidden="true" />
              <span>{t("autofight.hubPublishSubmit")}</span>
            </button>
          </div>

          {publishValidationReport ? (
            <div className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-destructive">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <span>{t("autofight.hubPublishValidationFailed")}</span>
                </span>
                <code className="font-mono text-[11px] text-muted-foreground">
                  {publishValidationReport.baas_cpp_commit.slice(0, 8)}
                </code>
              </div>
              <div className="max-h-44 space-y-1 overflow-y-auto">
                {publishValidationReport.errors.map((diag, idx) => (
                  <div
                    key={`${diag.code}:${diag.path}:${idx}`}
                    className="rounded border border-border bg-background/85 p-2 text-[11px]"
                  >
                    <div className="font-mono font-semibold text-destructive">
                      [{diag.severity.toUpperCase()}] {diag.code} · {diag.path}
                    </div>
                    <div className="text-foreground">{diag.message}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Search Filters Bar */}
      <div className="mb-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-secondary/35 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search
            className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={t("autofight.hubSearchPlaceholder")}
            aria-label={t("autofight.hubSearchPlaceholder")}
            className="h-8 w-full rounded-lg border border-border bg-background pr-2.5 pl-8 text-xs text-foreground"
          />
        </div>

        <input
          type="text"
          value={bossCodeFilter}
          onChange={(e) => setBossCodeFilter(e.target.value)}
          placeholder={t("autofight.hubFilterBoss")}
          aria-label={t("autofight.hubFilterBoss")}
          className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
        />

        <input
          type="text"
          value={studentsFilter}
          onChange={(e) => setStudentsFilter(e.target.value)}
          placeholder={t("autofight.hubFilterStudents")}
          aria-label={t("autofight.hubFilterStudents")}
          className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
        />

        <select
          value={serverFilter}
          onChange={(e) => setServerFilter(e.target.value as HubServer | "")}
          aria-label={t("autofight.hubFilterServer")}
          className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
        >
          <option value="">{t("autofight.hubFilterServer")}</option>
          {serverOptions.map(([val, text]) => (
            <option key={val} value={val}>
              {text}
            </option>
          ))}
        </select>

        <select
          value={languageFilter}
          onChange={(e) => setLanguageFilter(e.target.value as HubLanguage | "")}
          aria-label={t("autofight.hubFilterLanguage")}
          className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
        >
          <option value="">{t("autofight.hubFilterLanguage")}</option>
          {languageOptions.map(([val, text]) => (
            <option key={val} value={val}>
              {text}
            </option>
          ))}
        </select>

        <select
          value={gameModeFilter}
          onChange={(e) => setGameModeFilter(e.target.value as HubGameMode | "")}
          aria-label={t("autofight.hubFilterGameMode")}
          className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
        >
          <option value="">{t("autofight.hubFilterGameMode")}</option>
          {gameModeOptions.map(([val, text]) => (
            <option key={val} value={val}>
              {text}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value as HubDifficulty | "")}
            aria-label={t("autofight.hubFilterDifficulty")}
            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
          >
            <option value="">{t("autofight.hubFilterDifficulty")}</option>
            {difficultyOptions.map(([val, text]) => (
              <option key={val} value={val}>
                {text}
              </option>
            ))}
          </select>
          <select
            value={terrainFilter}
            onChange={(e) => setTerrainFilter(e.target.value as HubTerrain)}
            aria-label={t("autofight.hubFilterTerrain")}
            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
          >
            <option value="">{t("autofight.hubFilterTerrain")}</option>
            <option value="indoor">{t("autofight.hubTerrainIndoor")}</option>
            <option value="outdoor">{t("autofight.hubTerrainOutdoor")}</option>
            <option value="urban">{t("autofight.hubTerrainUrban")}</option>
          </select>
        </div>
      </div>

      {/* Results Area */}
      <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{t("autofight.hubResultsCount", { count: totalCount })}</span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="size-3.5 text-emerald-500" aria-hidden="true" />
          <span>{t("autofight.hubVerifiedBadge")}</span>
        </span>
      </div>

      {searchError ? (
        <div className="rounded-xl border border-border bg-surface-secondary/50 p-6 text-center text-muted-foreground">
          <p className="font-medium text-foreground">{t("autofight.hubOfflineHint")}</p>
          <p className="mt-1 font-mono text-[11px]">{searchError}</p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-secondary/50 p-6 text-center text-muted-foreground">
          {t("autofight.hubEmptyHint")}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
          {results.map((item) => {
            const isImporting = importingId === item.version_id;
            return (
              <div
                key={item.version_id}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-surface-secondary/45 p-3 transition-colors hover:border-sky-500/40"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {item.project_name}
                        </span>
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                          {item.version_label}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        @{item.owner_username} · {item.taxonomy.server}/{item.taxonomy.language} ·{" "}
                        {item.taxonomy.boss_code} · {item.taxonomy.difficulty}
                        {item.taxonomy.terrain ? ` · ${item.taxonomy.terrain}` : ""}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => void handleImportVersion(item)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      <span>{t("autofight.hubImportBtn")}</span>
                    </button>
                  </div>

                  {item.project_description ? (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {item.project_description}
                    </p>
                  ) : null}

                  {item.students.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.students.map((stu) => (
                        <span
                          key={stu}
                          className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                        >
                          {stu}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 font-mono text-[10px] text-muted-foreground">
                  <span>
                    {t("autofight.hubStampMeta", {
                      sha: item.axis_sha256.slice(0, 10),
                      commit: item.baas_cpp_commit.slice(0, 7),
                    })}
                  </span>
                  <span>
                    {item.battle_type} ·{" "}
                    {t("autofight.hubStateCountBadge", { count: item.state_count })}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
