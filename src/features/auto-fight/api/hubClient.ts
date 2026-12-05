import {
  computeBytesSha256Hex,
  saveLocalWorkflow,
  type LocalWorkflowApiOptions,
} from "@/features/auto-fight/api/localWorkflows";
import { parseAxisJsonToViewModel } from "@/features/auto-fight/model/workflow";
import { parseWorkflow as wasmParseWorkflow } from "@/features/auto-fight/wasm/wasmClient";
import type {
  WasmCheckDiagnostic,
  WasmContractInfo,
} from "@/features/auto-fight/wasm/wasmTypes";

export type HubServer = "CN" | "JP" | "Global";
export type HubLanguage = "zh-cn" | "ja-jp" | "en-us" | "zh-tw" | "ko-kr";
export type HubGameMode =
  | "total_assault"
  | "grand_assault"
  | "joint_firing_drill"
  | "scrimmage"
  | "mission"
  | "event"
  | "tactical_challenge"
  | "final_restriction_release";
export type HubDifficulty =
  | "NORMAL"
  | "HARD"
  | "VERYHARD"
  | "HARDCORE"
  | "EXTREME"
  | "INSANE"
  | "TORMENT"
  | "LUNATIC"
  | "STAGE";
export type HubTerrain = "" | "indoor" | "outdoor" | "urban";

export interface VersionTaxonomy {
  readonly server: HubServer;
  readonly language: HubLanguage;
  readonly game_mode: HubGameMode;
  readonly boss_code: string;
  readonly raid_season?: string;
  readonly terrain?: HubTerrain;
  readonly difficulty: HubDifficulty;
}

export interface HubVersionItem {
  readonly version_id: string;
  readonly project_id: string;
  readonly owner_username: string;
  readonly project_slug: string;
  readonly project_name: string;
  readonly project_description: string;
  readonly version_label: string;
  readonly release_notes: string;
  readonly axis_sha256: string;
  readonly byte_length: number;
  readonly baas_cpp_commit: string;
  readonly resource_identity: string;
  readonly warning_count: number;
  readonly taxonomy: VersionTaxonomy;
  readonly battle_type: string;
  readonly yolo_model: string;
  readonly state_count: number;
  readonly students: readonly string[];
  readonly published_at: string;
}

export interface HubSearchResponse {
  readonly items: readonly HubVersionItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface HubSearchFilters {
  readonly server?: HubServer | "";
  readonly language?: HubLanguage | "";
  readonly game_mode?: HubGameMode | "";
  readonly boss_code?: string;
  readonly raid_season?: string;
  readonly terrain?: HubTerrain;
  readonly difficulty?: HubDifficulty | "";
  readonly battle_type?: string;
  readonly q?: string;
  readonly students?: readonly string[] | string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface HubCheckDiagnostic {
  readonly severity: string;
  readonly code: string;
  readonly rule_id?: string;
  readonly path: string;
  readonly message: string;
  readonly related_paths?: readonly string[];
  readonly source_file?: string;
  readonly byte_offset?: number | null;
}

export interface HubCheckReport {
  readonly baas_cpp_commit: string;
  readonly resource_identity: string;
  readonly has_errors: boolean;
  readonly errors: readonly HubCheckDiagnostic[];
  readonly extracted_summary?: {
    readonly battle_type: string;
    readonly yolo_model: string;
    readonly state_count: number;
    readonly students: readonly string[];
    readonly front?: readonly string[];
    readonly back?: readonly string[];
    readonly all_appeared_skills?: readonly string[];
  };
}

export interface HubProject {
  readonly id: string;
  readonly owner_type: "user" | "org";
  readonly owner_id: number;
  readonly owner_username: string;
  readonly slug: string;
  readonly name: string;
  readonly visibility: "public" | "private";
  readonly current_revision: number;
  readonly latest_version_id?: string | null;
}

export interface HubDraftRevision {
  readonly project_id: string;
  readonly revision_number: number;
  readonly axis_sha256: string;
  readonly byte_length: number;
}

export interface HubPublishedVersion {
  readonly id: string;
  readonly project_id: string;
  readonly source_revision: number;
  readonly version_label: string;
  readonly release_notes: string;
  readonly axis_sha256: string;
  readonly byte_length: number;
  readonly baas_cpp_commit: string;
  readonly resource_identity: string;
  readonly warning_count: number;
  readonly diagnostics?: readonly HubCheckDiagnostic[];
  readonly taxonomy: VersionTaxonomy;
  readonly battle_type: string;
  readonly yolo_model: string;
  readonly state_count: number;
  readonly students: readonly string[];
  readonly published_at: string;
}

export class HubIntegrityMismatchError extends Error {
  public readonly versionId: string;
  public readonly expectedSha256: string;
  public readonly actualSha256: string;

  constructor(
    message: string,
    versionId: string,
    expectedSha256: string,
    actualSha256: string
  ) {
    super(message);
    this.name = "HubIntegrityMismatchError";
    this.versionId = versionId;
    this.expectedSha256 = expectedSha256;
    this.actualSha256 = actualSha256;
  }
}

export class HubLocalPrecheckFailedError extends Error {
  public readonly diagnostics: readonly WasmCheckDiagnostic[];

  constructor(message: string, diagnostics: readonly WasmCheckDiagnostic[]) {
    super(message);
    this.name = "HubLocalPrecheckFailedError";
    this.diagnostics = diagnostics;
  }
}

export class HubPublishValidationError extends Error {
  public readonly status = 422;
  public readonly code: string;
  public readonly validationReport?: HubCheckReport;

  constructor(message: string, code: string, validationReport?: HubCheckReport) {
    super(message);
    this.name = "HubPublishValidationError";
    this.code = code;
    this.validationReport = validationReport;
  }
}

export interface HubClientOptions {
  readonly hubBaseUrl?: string;
  readonly fetcher?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface DownloadAndImportHubInput {
  readonly versionId: string;
  readonly targetSlug: string;
  readonly name?: string;
  readonly expectedSha256?: string;
  readonly expectedRevision?: string | null;
  readonly baasCppCommit?: string;
  readonly resourceIdentity?: string;
  readonly server?: string;
  readonly language?: string;
  readonly localContractInfo?: WasmContractInfo | null;
  readonly localApiOptions?: LocalWorkflowApiOptions;
}

export interface HubImportResult {
  readonly slug: string;
  readonly sha256: string;
  readonly rawJsonText: string;
  readonly baasCppCommit: string;
  readonly remoteResourceIdentity: string;
  readonly localResourceIdentity: string;
  readonly resourceIdentityMismatch: boolean;
  readonly wasmPrecheckSkipped: boolean;
}

export interface PublishWorkflowToHubInput {
  readonly pat: string;
  readonly rawJsonText: string;
  readonly projectId?: string;
  readonly projectSlug?: string;
  readonly projectName: string;
  readonly projectSummary?: string;
  readonly visibility?: "public" | "private";
  readonly ifMatchRevision?: number;
  readonly versionLabel: string;
  readonly releaseNotes?: string;
  readonly taxonomy: VersionTaxonomy;
}

export interface PublishWorkflowToHubResult {
  readonly projectId: string;
  readonly draftRevision: HubDraftRevision;
  readonly publishedVersion: HubPublishedVersion;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveDefaultHubBaseUrl(): string {
  const envVal =
    typeof import.meta !== "undefined" &&
    import.meta.env &&
    typeof import.meta.env.VITE_GO_BAAS_HUB_URL === "string"
      ? import.meta.env.VITE_GO_BAAS_HUB_URL.trim()
      : "";
  return (envVal || "http://127.0.0.1:8080").replace(/\/+$/, "");
}

function normalizeHubBaseUrl(explicit?: string): string {
  const clean = (explicit ?? "").trim();
  return (clean || resolveDefaultHubBaseUrl()).replace(/\/+$/, "");
}

function serializeStudentsFilter(raw?: readonly string[] | string): string {
  if (!raw) return "";
  const list = Array.isArray(raw) ? raw : String(raw).split(",");
  return list
    .map((item) => item.trim())
    .filter(Boolean)
    .join(",");
}

export async function searchHubVersions(
  filters: HubSearchFilters = {},
  options: HubClientOptions = {}
): Promise<HubSearchResponse> {
  const fetcher = options.fetcher ?? fetch;
  const hubBase = normalizeHubBaseUrl(options.hubBaseUrl);
  const params = new URLSearchParams();

  if (filters.server) params.set("server", filters.server);
  if (filters.language) params.set("language", filters.language);
  if (filters.game_mode) params.set("game_mode", filters.game_mode);
  if (filters.boss_code?.trim()) params.set("boss_code", filters.boss_code.trim());
  if (filters.raid_season?.trim()) params.set("raid_season", filters.raid_season.trim());
  if (filters.terrain) params.set("terrain", filters.terrain);
  if (filters.difficulty) params.set("difficulty", filters.difficulty);
  if (filters.battle_type?.trim()) params.set("battle_type", filters.battle_type.trim());
  if (filters.q?.trim()) params.set("q", filters.q.trim());

  const studentsParam = serializeStudentsFilter(filters.students);
  if (studentsParam) params.set("students", studentsParam);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));

  const query = params.toString();
  const url = `${hubBase}/api/v1/hub/search${query ? `?${query}` : ""}`;
  const response = await fetcher(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(`Hub search failed (HTTP ${response.status})`);
  }

  const body: unknown = await response.json();
  if (!isPlainRecord(body)) {
    return { items: [], total: 0, limit: 20, offset: 0 };
  }
  const items = Array.isArray(body.items) ? (body.items as HubVersionItem[]) : [];
  return {
    items,
    total: typeof body.total === "number" ? body.total : items.length,
    limit: typeof body.limit === "number" ? body.limit : 20,
    offset: typeof body.offset === "number" ? body.offset : 0,
  };
}

export async function downloadAndImportHubVersion(
  input: DownloadAndImportHubInput,
  options: HubClientOptions = {}
): Promise<HubImportResult> {
  const fetcher = options.fetcher ?? fetch;
  const hubBase = normalizeHubBaseUrl(options.hubBaseUrl);
  const url = `${hubBase}/api/v1/hub/versions/${encodeURIComponent(input.versionId)}/axis.json`;

  const response = await fetcher(url, {
    method: "GET",
    headers: { Accept: "application/vnd.baas.axis+json, application/json" },
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(
      `Failed to download Hub version "${input.versionId}" (HTTP ${response.status})`
    );
  }

  // Read verbatim UTF-8 bytes without JSON re-serialization.
  const rawBytes = new Uint8Array(await response.arrayBuffer());
  const actualSha256 = (await computeBytesSha256Hex(rawBytes)).toLowerCase();

  const headerSha256 = (response.headers.get("X-BAAS-SHA256") ?? "").trim().toLowerCase();
  const catalogSha256 = (input.expectedSha256 ?? "").trim().toLowerCase();
  const authoritativeSha = headerSha256 || catalogSha256;

  if (
    !authoritativeSha ||
    actualSha256 !== authoritativeSha ||
    (headerSha256 && catalogSha256 && headerSha256 !== catalogSha256)
  ) {
    throw new HubIntegrityMismatchError(
      `SHA-256 mismatch for Hub version "${input.versionId}": expected ${
        authoritativeSha || "<missing>"
      }, got ${actualSha256}`,
      input.versionId,
      authoritativeSha,
      actualSha256
    );
  }

  const rawJsonText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);

  const remoteCommit =
    (response.headers.get("X-BAAS-Contract-Commit") ?? input.baasCppCommit ?? "").trim();
  const remoteResourceIdentity =
    (response.headers.get("X-BAAS-Resource-Identity") ?? input.resourceIdentity ?? "").trim();
  const resolvedServer =
    (response.headers.get("X-BAAS-Server") ?? input.server ?? "CN").trim() || "CN";
  const resolvedLanguage =
    (response.headers.get("X-BAAS-Language") ?? input.language ?? "zh-cn").trim() || "zh-cn";

  const localResourceIdentity = (input.localContractInfo?.resource_identity ?? "").trim();
  const resourceIdentityMismatch = Boolean(
    localResourceIdentity &&
      remoteResourceIdentity &&
      localResourceIdentity !== remoteResourceIdentity
  );

  // Run authoritative WASM pre-check when loaded; fall back cleanly to structural JSON check.
  let wasmPrecheckSkipped = false;
  const wasmCheck = await wasmParseWorkflow({
    rawJson: rawJsonText,
    server: resolvedServer,
    language: resolvedLanguage,
  });

  if (wasmCheck.status === "ok") {
    if (wasmCheck.data.has_errors) {
      throw new HubLocalPrecheckFailedError(
        `WASM pre-check rejected Hub version "${input.versionId}"`,
        wasmCheck.data.diagnostics
      );
    }
  } else {
    wasmPrecheckSkipped = true;
    const structural = parseAxisJsonToViewModel(rawJsonText, input.targetSlug, input.name);
    if (!structural.workflow) {
      throw new Error(`Downloaded Hub axis "${input.versionId}" is not a valid workflow JSON`);
    }
  }

  const saved = await saveLocalWorkflow(
    {
      slug: input.targetSlug,
      rawJsonText,
      sha256: actualSha256,
      expectedRevision: input.expectedRevision,
      name: input.name,
      hubVersionId: input.versionId,
      baasCppCommit: remoteCommit || undefined,
      resourceIdentity: remoteResourceIdentity || undefined,
      server: resolvedServer,
      language: resolvedLanguage,
    },
    input.localApiOptions
  );

  return {
    slug: saved.slug,
    sha256: saved.sha256,
    rawJsonText,
    baasCppCommit: remoteCommit,
    remoteResourceIdentity,
    localResourceIdentity,
    resourceIdentityMismatch,
    wasmPrecheckSkipped,
  };
}

export async function publishWorkflowToHub(
  input: PublishWorkflowToHubInput,
  options: HubClientOptions = {}
): Promise<PublishWorkflowToHubResult> {
  const pat = input.pat.trim();
  if (!pat) {
    throw new Error("Personal Access Token (baas_pat_*) is required to publish");
  }

  const fetcher = options.fetcher ?? fetch;
  const hubBase = normalizeHubBaseUrl(options.hubBaseUrl);
  const authHeader = `Bearer ${pat}`;

  let projectId = (input.projectId ?? "").trim();
  if (!projectId) {
    const createPayload: Record<string, unknown> = {
      name: input.projectName.trim(),
      visibility: input.visibility ?? "public",
    };
    if (input.projectSlug?.trim()) {
      createPayload.slug = input.projectSlug.trim();
    }
    if (input.projectSummary !== undefined) {
      createPayload["description"] = input.projectSummary;
    }

    const createRes = await fetcher(`${hubBase}/api/v1/projects`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(createPayload),
      signal: options.signal,
    });
    if (!createRes.ok) {
      throw new Error(`Failed to create Hub project (HTTP ${createRes.status})`);
    }
    const createdProject = (await createRes.json()) as HubProject;
    projectId = createdProject.id;
  }

  const draftHeaders: Record<string, string> = {
    Authorization: authHeader,
    "Content-Type": "application/vnd.baas.axis+json",
    Accept: "application/json",
  };
  if (input.ifMatchRevision !== undefined) {
    draftHeaders["If-Match-Revision"] = String(input.ifMatchRevision);
  }

  const rawAxisBytes = new TextEncoder().encode(input.rawJsonText);
  const draftRes = await fetcher(
    `${hubBase}/api/v1/projects/${encodeURIComponent(projectId)}/draft`,
    {
      method: "PUT",
      headers: draftHeaders,
      body: rawAxisBytes,
      signal: options.signal,
    }
  );
  if (!draftRes.ok) {
    throw new Error(`Failed to upload lossless draft revision (HTTP ${draftRes.status})`);
  }
  const draftRevision = (await draftRes.json()) as HubDraftRevision;

  const publishRes = await fetcher(
    `${hubBase}/api/v1/projects/${encodeURIComponent(projectId)}/versions`,
    {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json, application/problem+json",
      },
      body: JSON.stringify({
        revision_number: draftRevision.revision_number,
        version_label: input.versionLabel.trim(),
        release_notes: input.releaseNotes ?? "",
        taxonomy: input.taxonomy,
      }),
      signal: options.signal,
    }
  );

  if (publishRes.status === 422) {
    let detailMsg = "Workflow failed authoritative BAAS_Cpp validation";
    let errCode = "WORKFLOW_VALIDATION_FAILED";
    let report: HubCheckReport | undefined;
    try {
      const problem: unknown = await publishRes.json();
      if (isPlainRecord(problem)) {
        if (typeof problem.detail === "string" && problem.detail) {
          detailMsg = problem.detail;
        }
        if (typeof problem.code === "string" && problem.code) {
          errCode = problem.code;
        }
        if (isPlainRecord(problem.validation_report)) {
          report = problem.validation_report as unknown as HubCheckReport;
        }
      }
    } catch {
      /* Keep default 422 problem message if body is non-JSON. */
    }
    throw new HubPublishValidationError(detailMsg, errCode, report);
  }

  if (!publishRes.ok) {
    throw new Error(`Failed to publish workflow version (HTTP ${publishRes.status})`);
  }

  const publishedVersion = (await publishRes.json()) as HubPublishedVersion;
  return {
    projectId,
    draftRevision,
    publishedVersion,
  };
}
