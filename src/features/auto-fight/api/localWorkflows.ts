import { resolveHttpBase } from "@/store/WebsocketStore";

export interface LocalWorkflowSummary {
  readonly slug: string;
  readonly name: string;
  readonly filename: string;
  readonly sha256?: string;
  readonly updatedAt?: string | number;
  readonly sizeBytes?: number;
  readonly battleType?: string;
  readonly students?: readonly string[];
}

export interface LocalWorkflowDocument {
  readonly slug: string;
  readonly name: string;
  readonly rawJsonText: string;
  readonly sha256: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface LocalWorkflowListResult {
  readonly items: readonly LocalWorkflowSummary[];
  readonly offline: boolean;
  readonly errorMessage?: string;
}

export interface SaveLocalWorkflowInput {
  readonly slug: string;
  readonly rawJsonText: string;
  readonly expectedRevision?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export class LocalWorkflowRevisionConflictError extends Error {
  public readonly status = 409;
  public readonly currentSha256?: string;

  constructor(message: string, currentSha256?: string) {
    super(message);
    this.name = "LocalWorkflowRevisionConflictError";
    this.currentSha256 = currentSha256;
  }
}

export interface LocalWorkflowApiOptions {
  readonly baseUrl?: string;
  readonly fetcher?: typeof fetch;
  readonly signal?: AbortSignal;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBaseUrl(explicitBase?: string): string {
  const raw = explicitBase ?? resolveHttpBase();
  return raw.replace(/\/+$/, "");
}

/**
 * Computes a lowercase hex SHA-256 digest of UTF-8 text via WebCrypto when available,
 * falling back to a deterministic FNV-1a-based fingerprint on plain insecure HTTP contexts.
 */
export async function computeTextSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const byte of bytes) {
    h1 = Math.imul(h1 ^ byte, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((byte + 0x9e) & 0xff), 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${bytes.byteLength
    .toString(16)
    .padStart(16, "0")}`;
}

function parseSummaryEntry(entry: unknown): LocalWorkflowSummary | null {
  if (typeof entry === "string" && entry.trim()) {
    const clean = entry.replace(/\.json$/i, "");
    return {
      slug: clean,
      name: clean,
      filename: entry.endsWith(".json") ? entry : `${entry}.json`,
    };
  }
  if (!isPlainRecord(entry)) return null;
  const rawSlug =
    (typeof entry.slug === "string" && entry.slug) ||
    (typeof entry.id === "string" && entry.id) ||
    (typeof entry.filename === "string" && entry.filename.replace(/\.json$/i, "")) ||
    "";
  const slug = rawSlug.trim();
  if (!slug) return null;
  const filename =
    typeof entry.filename === "string" && entry.filename.trim()
      ? entry.filename.trim()
      : `${slug}.json`;
  const name =
    (typeof entry.name === "string" && entry.name.trim()) ||
    (typeof entry.display_name === "string" && entry.display_name.trim()) ||
    slug;

  return {
    slug,
    name,
    filename,
    sha256:
      typeof entry.sha256 === "string"
        ? entry.sha256
        : typeof entry.revision === "string"
          ? entry.revision
          : undefined,
    updatedAt:
      typeof entry.updated_at === "string" || typeof entry.updated_at === "number"
        ? entry.updated_at
        : typeof entry.updatedAt === "string" || typeof entry.updatedAt === "number"
          ? entry.updatedAt
          : undefined,
    sizeBytes:
      typeof entry.size_bytes === "number"
        ? entry.size_bytes
        : typeof entry.size === "number"
          ? entry.size
          : undefined,
    battleType: typeof entry.battle_type === "string" ? entry.battle_type : undefined,
    students: Array.isArray(entry.students)
      ? entry.students.filter((s): s is string => typeof s === "string")
      : undefined,
  };
}

export async function listLocalWorkflows(
  options: LocalWorkflowApiOptions = {}
): Promise<LocalWorkflowListResult> {
  const fetcher = options.fetcher ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  try {
    const response = await fetcher(`${baseUrl}/api/v1/workflows/local`, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: options.signal,
    });
    if (response.status === 404 || response.status === 501) {
      return { items: [], offline: true };
    }
    if (!response.ok) {
      return {
        items: [],
        offline: true,
        errorMessage: `HTTP ${response.status}`,
      };
    }
    const payload: unknown = await response.json();
    const rawList = Array.isArray(payload)
      ? payload
      : isPlainRecord(payload) && Array.isArray(payload.workflows)
        ? payload.workflows
        : isPlainRecord(payload) && Array.isArray(payload.items)
          ? payload.items
          : [];
    const items = rawList
      .map(parseSummaryEntry)
      .filter((item): item is LocalWorkflowSummary => item !== null);
    return { items, offline: false };
  } catch (error) {
    return {
      items: [],
      offline: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function getLocalWorkflow(
  slug: string,
  options: LocalWorkflowApiOptions = {}
): Promise<LocalWorkflowDocument> {
  const fetcher = options.fetcher ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const response = await fetcher(
    `${baseUrl}/api/v1/workflows/local/${encodeURIComponent(slug)}`,
    {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: options.signal,
    }
  );
  if (!response.ok) {
    throw new Error(`Failed to load workflow "${slug}" (HTTP ${response.status})`);
  }

  const rawBody = await response.text();
  const parsed: unknown = JSON.parse(rawBody);

  // Support both envelope responses ({ slug, raw_json, sha256, meta }) and direct axis JSON responses.
  if (
    isPlainRecord(parsed) &&
    !("states" in parsed && "start_state" in parsed) &&
    (typeof parsed.raw_json === "string" ||
      typeof parsed.content === "string" ||
      isPlainRecord(parsed.workflow))
  ) {
    const rawJsonText =
      typeof parsed.raw_json === "string"
        ? parsed.raw_json
        : typeof parsed.content === "string"
          ? parsed.content
          : JSON.stringify(parsed.workflow, null, 2);
    const sha256 =
      typeof parsed.sha256 === "string" && parsed.sha256
        ? parsed.sha256
        : response.headers.get("X-BAAS-SHA256") ?? (await computeTextSha256Hex(rawJsonText));
    const name =
      (typeof parsed.name === "string" && parsed.name) ||
      (isPlainRecord(parsed.meta) && typeof parsed.meta.name === "string" && parsed.meta.name) ||
      slug;
    return {
      slug,
      name,
      rawJsonText,
      sha256,
      meta: isPlainRecord(parsed.meta) ? parsed.meta : undefined,
    };
  }

  const sha256 =
    response.headers.get("X-BAAS-SHA256") ?? (await computeTextSha256Hex(rawBody));
  const name = isPlainRecord(parsed) && typeof parsed.name === "string" ? parsed.name : slug;
  return {
    slug,
    name,
    rawJsonText: rawBody,
    sha256,
  };
}

export async function saveLocalWorkflow(
  input: SaveLocalWorkflowInput,
  options: LocalWorkflowApiOptions = {}
): Promise<{ slug: string; sha256: string }> {
  const fetcher = options.fetcher ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const response = await fetcher(`${baseUrl}/api/v1/workflows/local`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      slug: input.slug,
      raw_json: input.rawJsonText,
      expected_revision: input.expectedRevision,
      meta: input.meta,
    }),
    signal: options.signal,
  });

  if (response.status === 409) {
    let currentSha: string | undefined;
    try {
      const body: unknown = await response.json();
      if (isPlainRecord(body) && typeof body.current_sha256 === "string") {
        currentSha = body.current_sha256;
      }
    } catch {
      /* Body may be plain text on conflict. */
    }
    throw new LocalWorkflowRevisionConflictError(
      `Workflow "${input.slug}" changed on disk before save`,
      currentSha
    );
  }

  if (!response.ok) {
    throw new Error(`Failed to save workflow "${input.slug}" (HTTP ${response.status})`);
  }

  let savedSha: string | undefined;
  try {
    const body: unknown = await response.json();
    if (isPlainRecord(body) && typeof body.sha256 === "string") {
      savedSha = body.sha256;
    }
  } catch {
    /* Fall back to client-computed digest when response body is empty. */
  }

  return {
    slug: input.slug,
    sha256: savedSha ?? (await computeTextSha256Hex(input.rawJsonText)),
  };
}

export async function deleteLocalWorkflow(
  slug: string,
  expectedRevision?: string,
  options: LocalWorkflowApiOptions = {}
): Promise<void> {
  const fetcher = options.fetcher ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const query = expectedRevision
    ? `?expected_revision=${encodeURIComponent(expectedRevision)}`
    : "";
  const response = await fetcher(
    `${baseUrl}/api/v1/workflows/local/${encodeURIComponent(slug)}${query}`,
    {
      method: "DELETE",
      credentials: "include",
      signal: options.signal,
    }
  );
  if (response.status === 409) {
    throw new LocalWorkflowRevisionConflictError(
      `Workflow "${slug}" changed on disk before delete`
    );
  }
  if (!response.ok) {
    throw new Error(`Failed to delete workflow "${slug}" (HTTP ${response.status})`);
  }
}
