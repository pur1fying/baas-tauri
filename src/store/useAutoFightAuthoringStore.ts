import { create } from "zustand";

import {
  computeTextSha256Hex,
  getLocalWorkflow,
  LocalWorkflowRevisionConflictError,
  saveLocalWorkflow,
  type LocalWorkflowApiOptions,
  type LocalWorkflowDocument,
} from "@/features/auto-fight/api/localWorkflows";
import {
  applyOperations as wasmApplyOperations,
  diffWorkflow as wasmDiffWorkflow,
  getContractInfo as wasmGetContractInfo,
} from "@/features/auto-fight/wasm/wasmClient";
import type {
  DomainDiffEntry,
  TypedDomainOperation,
  WasmCheckDiagnostic,
  WasmContractInfo,
} from "@/features/auto-fight/wasm/wasmTypes";

const MAX_UNDO_DEPTH = 50;

export type AuthoringSourceKind = "sample" | "local" | "uploaded";
export type WriterLeaseOwner = "ui" | "mcp";
export type WasmAvailability = "unknown" | "ready" | "unavailable";

export interface AuthoringSnapshot {
  readonly rawJson: string;
  readonly draftSha256: string;
}

export interface RevisionConflictState {
  readonly currentDiskSha256?: string;
  readonly diskRawJson?: string;
  readonly diff?: readonly DomainDiffEntry[];
  readonly message: string;
}

export type ApplyOperationsOutcome =
  | {
      readonly applied: true;
      readonly reason: "OK";
      readonly diagnostics: readonly WasmCheckDiagnostic[];
    }
  | {
      readonly applied: false;
      readonly reason:
        | "MCP_LEASE_ACTIVE"
        | "DOCUMENT_CHANGED"
        | "WASM_UNAVAILABLE"
        | "VALIDATION_REJECTED"
        | "WASM_ERROR";
      readonly diagnostics: readonly WasmCheckDiagnostic[];
      readonly errorMessage?: string;
    };

export type ToggleMcpOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "DIRTY_DRAFT" };

export type SaveToDiskOutcome =
  | { readonly ok: true; readonly slug: string; readonly sha256: string }
  | {
      readonly ok: false;
      readonly conflict: boolean;
      readonly currentSha256?: string;
      readonly errorMessage: string;
    };

export interface AutoFightAuthoringState {
  readonly slug: string | null;
  readonly sourceKind: AuthoringSourceKind;
  readonly rawJson: string;
  readonly draftSha256: string;
  readonly diskSha256: string | null;
  readonly writerLease: WriterLeaseOwner;
  readonly undoStack: readonly AuthoringSnapshot[];
  readonly redoStack: readonly AuthoringSnapshot[];
  readonly contractInfo: WasmContractInfo | null;
  readonly wasmStatus: WasmAvailability;
  readonly busy: boolean;
  readonly lastError: string | null;
  readonly lastDiagnostics: readonly WasmCheckDiagnostic[];
  readonly lastDiff: readonly DomainDiffEntry[];
  readonly conflictState: RevisionConflictState | null;
  readonly dirtyMcpPrompt: boolean;

  probeContractInfo: () => Promise<WasmContractInfo | null>;
  openDocument: (input: {
    readonly slug: string;
    readonly sourceKind: AuthoringSourceKind;
    readonly rawJson: string;
    readonly diskSha256: string | null;
    readonly sha256?: string;
  }) => Promise<void>;
  openLocalDocument: (
    slug: string,
    isCurrent: () => boolean,
    apiOptions?: LocalWorkflowApiOptions
  ) => Promise<LocalWorkflowDocument | null>;
  applyOperations: (
    operations: readonly TypedDomainOperation[],
    options?: { readonly server?: string; readonly language?: string }
  ) => Promise<ApplyOperationsOutcome>;
  undo: () => boolean;
  redo: () => boolean;
  toggleMcpMode: (enable: boolean) => ToggleMcpOutcome;
  dismissDirtyMcpPrompt: () => void;
  discardDraftChanges: () => void;
  reloadFromDisk: (apiOptions?: LocalWorkflowApiOptions) => Promise<boolean>;
  compareConflictWithDisk: (apiOptions?: LocalWorkflowApiOptions) => Promise<void>;
  dismissConflict: () => void;
  onExternalDiskSnapshot: (doc: {
    readonly slug: string;
    readonly rawJsonText: string;
    readonly sha256: string;
  }) => "unchanged" | "reloaded" | "conflict";
  saveToDisk: (options?: {
    readonly expectedDocument?: {
      readonly slug: string;
      readonly sourceKind: AuthoringSourceKind;
    };
    readonly targetSlug?: string;
    readonly name?: string;
    readonly server?: string;
    readonly language?: string;
    readonly apiOptions?: LocalWorkflowApiOptions;
  }) => Promise<SaveToDiskOutcome>;
  resetStore: () => void;
}

export function isAuthoringDraftDirty(
  state: Pick<
    AutoFightAuthoringState,
    "sourceKind" | "draftSha256" | "diskSha256" | "undoStack"
  >
): boolean {
  if (state.sourceKind === "local" && state.diskSha256 !== null) {
    return state.draftSha256 !== state.diskSha256;
  }
  return state.undoStack.length > 0;
}

const INITIAL_STATE = {
  slug: null as string | null,
  sourceKind: "sample" as AuthoringSourceKind,
  rawJson: "",
  draftSha256: "",
  diskSha256: null as string | null,
  writerLease: "ui" as WriterLeaseOwner,
  undoStack: [] as readonly AuthoringSnapshot[],
  redoStack: [] as readonly AuthoringSnapshot[],
  contractInfo: null as WasmContractInfo | null,
  wasmStatus: "unknown" as WasmAvailability,
  busy: false,
  lastError: null as string | null,
  lastDiagnostics: [] as readonly WasmCheckDiagnostic[],
  lastDiff: [] as readonly DomainDiffEntry[],
  conflictState: null as RevisionConflictState | null,
  dirtyMcpPrompt: false,
};

// Distinguish reopening the same slug from continuing to edit an existing document.
let documentVersion = 0;

export const useAutoFightAuthoringStore = create<AutoFightAuthoringState>((set, get) => ({
  ...INITIAL_STATE,

  probeContractInfo: async () => {
    const res = await wasmGetContractInfo();
    if (res.status === "ok") {
      set({ contractInfo: res.data, wasmStatus: "ready" });
      return res.data;
    }
    if (res.status === "unavailable") {
      set({ contractInfo: null, wasmStatus: "unavailable" });
      return null;
    }
    set({ wasmStatus: "unavailable", lastError: res.message });
    return null;
  },

  openDocument: async (input) => {
    const version = ++documentVersion;
    const sha256 = input.sha256 ?? (await computeTextSha256Hex(input.rawJson));
    if (version !== documentVersion) return;
    set((prev) => ({
      slug: input.slug,
      sourceKind: input.sourceKind,
      rawJson: input.rawJson,
      draftSha256: sha256,
      diskSha256: input.diskSha256,
      writerLease: input.sourceKind === "local" ? prev.writerLease : "ui",
      busy: false,
      undoStack: [],
      redoStack: [],
      lastError: null,
      lastDiagnostics: [],
      lastDiff: [],
      conflictState: null,
      dirtyMcpPrompt: false,
    }));
  },

  openLocalDocument: async (slug, isCurrent, apiOptions) => {
    const doc = await getLocalWorkflow(slug, apiOptions);
    if (!isCurrent()) return null;
    if (doc.slug !== slug) throw new Error("Unexpected workflow slug");
    await get().openDocument({
      slug,
      sourceKind: "local",
      rawJson: doc.rawJsonText,
      diskSha256: doc.sha256,
      sha256: doc.sha256,
    });
    return doc;
  },

  applyOperations: async (operations, options) => {
    const snapshot = get();
    const version = documentVersion;
    const documentChanged = {
      applied: false,
      reason: "DOCUMENT_CHANGED",
      diagnostics: [],
    } as const;
    if (snapshot.writerLease === "mcp") {
      return {
        applied: false,
        reason: "MCP_LEASE_ACTIVE",
        diagnostics: [],
        errorMessage: "MCP writer lease is active; UI edits are disabled.",
      };
    }

    set({ busy: true, lastError: null });
    try {
      const res = await wasmApplyOperations({
        rawJson: snapshot.rawJson,
        operations,
        server: options?.server,
        language: options?.language,
      });
      if (version !== documentVersion) return documentChanged;

      if (res.status === "unavailable") {
        set({ busy: false, wasmStatus: "unavailable" });
        return {
          applied: false,
          reason: "WASM_UNAVAILABLE",
          diagnostics: [],
          errorMessage: res.message,
        };
      }

      if (res.status === "error") {
        set({ busy: false, lastError: res.message });
        return {
          applied: false,
          reason: "WASM_ERROR",
          diagnostics: [],
          errorMessage: res.message,
        };
      }

      set({ wasmStatus: "ready" });

      if (res.data.applied && typeof res.data.raw_json === "string") {
        const nextRawJson = res.data.raw_json;
        const nextSha = res.data.sha256 ?? (await computeTextSha256Hex(nextRawJson));
        if (version !== documentVersion) return documentChanged;
        const priorEntry: AuthoringSnapshot = {
          rawJson: snapshot.rawJson,
          draftSha256: snapshot.draftSha256,
        };
        const nextUndo = [...snapshot.undoStack, priorEntry].slice(-MAX_UNDO_DEPTH);
        set({
          busy: false,
          rawJson: nextRawJson,
          draftSha256: nextSha,
          undoStack: nextUndo,
          redoStack: [],
          lastDiagnostics: res.data.diagnostics,
          lastDiff: res.data.diff,
          lastError: null,
        });
        return {
          applied: true,
          reason: "OK",
          diagnostics: res.data.diagnostics,
        };
      }

      // Rejected batch: keep rawJson, draftSha256, and undoStack completely untouched.
      set({
        busy: false,
        lastDiagnostics: res.data.diagnostics,
      });
      return {
        applied: false,
        reason: "VALIDATION_REJECTED",
        diagnostics: res.data.diagnostics,
      };
    } catch (error) {
      if (version !== documentVersion) return documentChanged;
      const msg = error instanceof Error ? error.message : String(error);
      set({ busy: false, lastError: msg });
      return {
        applied: false,
        reason: "WASM_ERROR",
        diagnostics: [],
        errorMessage: msg,
      };
    }
  },

  undo: () => {
    const state = get();
    if (state.writerLease === "mcp" || state.undoStack.length === 0) {
      return false;
    }
    const previous = state.undoStack[state.undoStack.length - 1];
    const current: AuthoringSnapshot = {
      rawJson: state.rawJson,
      draftSha256: state.draftSha256,
    };
    set({
      rawJson: previous.rawJson,
      draftSha256: previous.draftSha256,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, current],
      lastDiagnostics: [],
    });
    return true;
  },

  redo: () => {
    const state = get();
    if (state.writerLease === "mcp" || state.redoStack.length === 0) {
      return false;
    }
    const next = state.redoStack[state.redoStack.length - 1];
    const current: AuthoringSnapshot = {
      rawJson: state.rawJson,
      draftSha256: state.draftSha256,
    };
    set({
      rawJson: next.rawJson,
      draftSha256: next.draftSha256,
      undoStack: [...state.undoStack, current].slice(-MAX_UNDO_DEPTH),
      redoStack: state.redoStack.slice(0, -1),
      lastDiagnostics: [],
    });
    return true;
  },

  toggleMcpMode: (enable) => {
    if (!enable) {
      set({ writerLease: "ui", dirtyMcpPrompt: false });
      return { ok: true };
    }
    const state = get();
    if (isAuthoringDraftDirty(state)) {
      set({ dirtyMcpPrompt: true });
      return { ok: false, reason: "DIRTY_DRAFT" };
    }
    set({ writerLease: "mcp", dirtyMcpPrompt: false });
    return { ok: true };
  },

  dismissDirtyMcpPrompt: () => {
    set({ dirtyMcpPrompt: false });
  },

  discardDraftChanges: () => {
    const state = get();
    if (state.undoStack.length === 0) {
      set({ dirtyMcpPrompt: false, lastDiagnostics: [], lastError: null });
      return;
    }
    const baseline = state.undoStack[0];
    set({
      rawJson: baseline.rawJson,
      draftSha256: baseline.draftSha256,
      undoStack: [],
      redoStack: [],
      dirtyMcpPrompt: false,
      lastDiagnostics: [],
      lastDiff: [],
      lastError: null,
    });
  },

  reloadFromDisk: async (apiOptions) => {
    const slug = get().slug;
    if (!slug || get().sourceKind !== "local") return false;
    const version = documentVersion;
    set({ busy: true, lastError: null });
    try {
      const doc = await getLocalWorkflow(slug, apiOptions);
      if (version !== documentVersion) return false;
      if (doc.slug !== slug) throw new Error("Unexpected workflow slug");
      set({
        busy: false,
        sourceKind: "local",
        rawJson: doc.rawJsonText,
        draftSha256: doc.sha256,
        diskSha256: doc.sha256,
        undoStack: [],
        redoStack: [],
        conflictState: null,
        dirtyMcpPrompt: false,
        lastDiagnostics: [],
        lastDiff: [],
      });
      return true;
    } catch (error) {
      if (version !== documentVersion) return false;
      set({
        busy: false,
        lastError: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  },

  compareConflictWithDisk: async (apiOptions) => {
    const state = get();
    if (!state.slug || !state.conflictState) return;
    const version = documentVersion;
    try {
      const diskDoc = await getLocalWorkflow(state.slug, apiOptions);
      const diffRes = await wasmDiffWorkflow({
        beforeJson: diskDoc.rawJsonText,
        afterJson: state.rawJson,
      });
      if (version !== documentVersion) return;
      set({
        conflictState: {
          ...state.conflictState,
          currentDiskSha256: diskDoc.sha256,
          diskRawJson: diskDoc.rawJsonText,
          diff: diffRes.status === "ok" ? diffRes.data.diff : undefined,
        },
      });
    } catch (error) {
      if (version !== documentVersion) return;
      set({
        lastError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  dismissConflict: () => {
    set({ conflictState: null });
  },

  onExternalDiskSnapshot: (doc) => {
    const state = get();
    if (
      state.sourceKind !== "local" ||
      state.slug !== doc.slug ||
      doc.sha256 === state.diskSha256
    ) {
      return "unchanged";
    }
    if (state.writerLease === "mcp" || !isAuthoringDraftDirty(state)) {
      set({
        rawJson: doc.rawJsonText,
        draftSha256: doc.sha256,
        diskSha256: doc.sha256,
        undoStack: [],
        redoStack: [],
        conflictState: null,
      });
      return "reloaded";
    }
    set({
      conflictState: {
        currentDiskSha256: doc.sha256,
        diskRawJson: doc.rawJsonText,
        message: "REVISION_CONFLICT",
      },
    });
    return "conflict";
  },

  saveToDisk: async (options) => {
    const state = get();
    const targetSlug = (options?.targetSlug ?? state.slug ?? "").trim();
    if (!targetSlug) {
      return {
        ok: false,
        conflict: false,
        errorMessage: "Missing workflow slug",
      };
    }

    const expectedDocument = options?.expectedDocument;
    if (
      !state.slug ||
      state.busy ||
      state.writerLease !== "ui" ||
      (expectedDocument &&
        (state.slug !== expectedDocument.slug ||
          state.sourceKind !== expectedDocument.sourceKind)) ||
      (state.sourceKind === "local" && (targetSlug !== state.slug || !state.diskSha256))
    ) {
      return { ok: false, conflict: false, errorMessage: "Workflow is not ready to save" };
    }

    const version = documentVersion;
    const expectedRevision = state.sourceKind === "local" ? state.diskSha256 : undefined;

    set({ busy: true, lastError: null });
    try {
      const saved = await saveLocalWorkflow(
        {
          slug: targetSlug,
          rawJsonText: state.rawJson,
          sha256: state.draftSha256 || undefined,
          expectedRevision,
          name: options?.name,
          baasCppCommit: state.contractInfo?.baas_cpp_commit || undefined,
          resourceIdentity: state.contractInfo?.resource_identity || undefined,
          server: options?.server,
          language: options?.language,
        },
        options?.apiOptions
      );
      if (version !== documentVersion) {
        return { ok: true, slug: saved.slug, sha256: saved.sha256 };
      }
      set({
        busy: false,
        slug: saved.slug,
        sourceKind: "local",
        draftSha256: saved.sha256,
        diskSha256: saved.sha256,
        conflictState: null,
        dirtyMcpPrompt: false,
        lastError: null,
      });
      return { ok: true, slug: saved.slug, sha256: saved.sha256 };
    } catch (error) {
      if (error instanceof LocalWorkflowRevisionConflictError) {
        if (version === documentVersion)
          set({
            busy: false,
            conflictState: {
              currentDiskSha256: error.currentSha256,
              message: error.message,
            },
          });
        return {
          ok: false,
          conflict: true,
          currentSha256: error.currentSha256,
          errorMessage: error.message,
        };
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (version === documentVersion) set({ busy: false, lastError: msg });
      return {
        ok: false,
        conflict: false,
        errorMessage: msg,
      };
    }
  },

  resetStore: () => {
    documentVersion++;
    set({ ...INITIAL_STATE });
  },
}));
