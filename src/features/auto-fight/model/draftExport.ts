interface WorkflowSelection {
  readonly source: "sample" | "local" | "uploaded";
  readonly id: string;
}

interface AuthoringDraft {
  readonly sourceKind: WorkflowSelection["source"];
  readonly slug: string | null;
  readonly rawJson: string;
  readonly busy: boolean;
}

/** Take a snapshot of the authoring text, not the graph projection or last saved file. */
export function getWorkflowDraftExport(
  selection: WorkflowSelection,
  draft: AuthoringDraft,
  localDocument: { readonly slug: string } | null,
  loading: boolean
): { filename: string; rawJson: string } | null {
  if (
    loading ||
    draft.busy ||
    selection.id !== draft.slug ||
    selection.source !== draft.sourceKind ||
    (selection.source === "local" && localDocument?.slug !== selection.id) ||
    !draft.rawJson.trim()
  ) {
    return null;
  }

  // Keep the proposed filename portable; the explicit suffix also avoids reserved names.
  const stem = selection.id
    .trim()
    .replace(/\.json$/i, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const shortStem = Array.from(stem).slice(0, 60).join("") || "workflow";
  return { filename: `${shortStem}-draft.json`, rawJson: draft.rawJson };
}
