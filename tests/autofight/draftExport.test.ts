import { describe, expect, it } from "vitest";

import { getWorkflowDraftExport } from "@/features/auto-fight/model/draftExport";

const selection = { source: "local", id: "作战轴" } as const;
const rawJson = '{\n  "name": "ユウカ", "未知字段": [1, 2]\n}\n';
const draft = { sourceKind: "local", slug: selection.id, rawJson, busy: false } as const;

describe("workbench draft export", () => {
  it("uses the exact active draft text, preserving Unicode, unknown fields, and formatting", () => {
    expect(getWorkflowDraftExport(selection, draft, { slug: selection.id }, false)).toEqual({
      filename: "作战轴-draft.json",
      rawJson,
    });
  });

  it("does not export another workflow, even when a matching slug was loaded from another source", () => {
    expect(getWorkflowDraftExport(selection, draft, { slug: "old" }, false)).toBeNull();
    expect(
      getWorkflowDraftExport({ ...selection, id: "new" }, draft, { slug: "new" }, false)
    ).toBeNull();
    expect(
      getWorkflowDraftExport({ ...selection, source: "uploaded" }, draft, null, false)
    ).toBeNull();
  });

  it("does not use a blank draft or a fallback while the selection is loading", () => {
    expect(getWorkflowDraftExport(selection, draft, { slug: selection.id }, true)).toBeNull();
    expect(
      getWorkflowDraftExport(selection, { ...draft, rawJson: " " }, { slug: selection.id }, false)
    ).toBeNull();
    expect(
      getWorkflowDraftExport(selection, { ...draft, busy: true }, { slug: selection.id }, false)
    ).toBeNull();
    expect(getWorkflowDraftExport(selection, draft, null, false)).toBeNull();
  });

  it("exports an imported draft with a portable filename distinct from the original", () => {
    const id = "..\\folder/CON:*?.JSON";
    const imported = { ...draft, sourceKind: "uploaded", slug: id } as const;
    expect(getWorkflowDraftExport({ source: "uploaded", id }, imported, null, false)).toEqual({
      filename: "folder-CON-draft.json",
      rawJson,
    });
  });

  it("also allows a built-in sample draft without a disk document", () => {
    const id = "sample";
    const sample = { ...draft, sourceKind: "sample", slug: id } as const;
    expect(getWorkflowDraftExport({ source: "sample", id }, sample, null, false)).toEqual({
      filename: "sample-draft.json",
      rawJson,
    });
  });
});
