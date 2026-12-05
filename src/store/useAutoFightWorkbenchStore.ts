import { create } from "zustand";

export const AUTOFIGHT_OPEN_EVENT = "baas:open-autofight";
export const DEFAULT_DEMO_WORKFLOW_ID = "sample-raid-hovercraft-insane";

export interface UploadedWorkflowEntry {
  readonly id: string;
  readonly filename: string;
  readonly rawJsonText: string;
  readonly sha256: string;
}

export interface AutoFightWorkbenchState {
  readonly requestedWorkflowSlug: string | null;
  readonly uploadedWorkflows: readonly UploadedWorkflowEntry[];
  requestOpenWorkflow: (slug?: string | null) => void;
  consumeRequestedWorkflow: () => string | null;
  upsertUploadedWorkflow: (entry: UploadedWorkflowEntry) => void;
  removeUploadedWorkflow: (id: string) => void;
}

export const useAutoFightWorkbenchStore = create<AutoFightWorkbenchState>((set, get) => ({
  requestedWorkflowSlug: null,
  uploadedWorkflows: [],

  requestOpenWorkflow: (slug = null) => {
    set({ requestedWorkflowSlug: slug && slug.trim() ? slug.trim() : null });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(AUTOFIGHT_OPEN_EVENT));
    }
  },

  consumeRequestedWorkflow: () => {
    const slug = get().requestedWorkflowSlug;
    if (slug !== null) {
      set({ requestedWorkflowSlug: null });
    }
    return slug;
  },

  upsertUploadedWorkflow: (entry) => {
    set((state) => {
      const filtered = state.uploadedWorkflows.filter((item) => item.id !== entry.id);
      return { uploadedWorkflows: [entry, ...filtered] };
    });
  },

  removeUploadedWorkflow: (id) => {
    set((state) => ({
      uploadedWorkflows: state.uploadedWorkflows.filter((item) => item.id !== id),
    }));
  },
}));
