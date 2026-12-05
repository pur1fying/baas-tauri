import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { PanelRightClose, Pin, X } from "lucide-react";

import { DetailContent } from "@/features/auto-fight/details/DetailContent";
import type {
  DetailResourceRef,
  DetailTabsState,
} from "@/features/auto-fight/details/detailTabsReducer";
import type { WorkflowViewModel } from "@/features/auto-fight/model/workflow";
import { useAppTranslation } from "@/shared/useAppTranslation";

interface DetailDockProps {
  readonly workflow: WorkflowViewModel;
  readonly tabsState: DetailTabsState;
  readonly onActivate: (key: string) => void;
  readonly onPin: (key: string) => void;
  readonly onClose: (key: string) => void;
  readonly onCollapse: () => void;
  readonly onOpenDetail: (resource: DetailResourceRef) => void;
}

const MIN_DOCK_WIDTH = 280;
const MAX_DOCK_WIDTH = 560;
const DEFAULT_DOCK_WIDTH = 356;

export function DetailDock({
  workflow,
  tabsState,
  onActivate,
  onPin,
  onClose,
  onCollapse,
  onOpenDetail,
}: DetailDockProps) {
  const { t } = useAppTranslation();
  const [width, setWidth] = useState(DEFAULT_DOCK_WIDTH);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const activeTab = tabsState.tabs.find((tab) => tab.key === tabsState.activeKey);

  const onPointerDownResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragStartRef.current = { startX: event.clientX, startWidth: width };

      const onMove = (moveEvent: PointerEvent) => {
        if (!dragStartRef.current) return;
        const delta = dragStartRef.current.startX - moveEvent.clientX;
        const nextWidth = Math.min(
          MAX_DOCK_WIDTH,
          Math.max(MIN_DOCK_WIDTH, dragStartRef.current.startWidth + delta)
        );
        setWidth(nextWidth);
      };
      const onUp = () => {
        dragStartRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [width]
  );

  return (
    <aside
      aria-label={t("autofight.inspectorTitle")}
      style={{ width }}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border bg-card max-lg:!w-full max-lg:border-t max-lg:border-l-0"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("autofight.resizeInspector")}
        tabIndex={0}
        onPointerDown={onPointerDownResize}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            setWidth((w) => Math.min(MAX_DOCK_WIDTH, w + 20));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setWidth((w) => Math.max(MIN_DOCK_WIDTH, w - 20));
          }
        }}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize hover:bg-sky-500/30 lg:block"
      />

      <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-border bg-surface-secondary/60 px-2">
        <div
          role="tablist"
          aria-label={t("autofight.openDetailTabs")}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {tabsState.tabs.length === 0 ? (
            <span className="px-2 text-xs font-medium text-muted-foreground">
              {t("autofight.inspectorTitle")}
            </span>
          ) : (
            tabsState.tabs.map((tab) => {
              const selected = tab.key === tabsState.activeKey;
              return (
                <div
                  key={tab.key}
                  className={`flex shrink-0 items-center rounded-md border text-xs transition-colors ${
                    selected
                      ? "border-border-strong bg-background text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onActivate(tab.key)}
                    onDoubleClick={() => onPin(tab.key)}
                    className={`max-w-[132px] truncate px-2 py-1 ${
                      tab.isPreview ? "italic" : "font-medium"
                    }`}
                  >
                    {tab.resource.name}
                  </button>
                  {tab.isPreview ? (
                    <button
                      type="button"
                      aria-label={t("autofight.pinTab", { name: tab.resource.name })}
                      onClick={() => onPin(tab.key)}
                      className="p-1 text-muted-foreground hover:text-foreground"
                    >
                      <Pin className="size-3" aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t("autofight.closeTab", { name: tab.resource.name })}
                    onClick={() => onClose(tab.key)}
                    className="p-1 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
        <button
          type="button"
          aria-label={t("autofight.hideInspector")}
          onClick={onCollapse}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PanelRightClose className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {activeTab === undefined ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <p>{t("autofight.inspectorEmptyHint")}</p>
            <button
              type="button"
              onClick={() =>
                onOpenDetail({
                  kind: "workflow",
                  id: workflow.id,
                  name: workflow.name,
                })
              }
              className="rounded-md border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
            >
              {t("autofight.inspectWorkflowRoot")}
            </button>
          </div>
        ) : (
          <DetailContent
            workflow={workflow}
            resource={activeTab.resource}
            onOpenDetail={onOpenDetail}
          />
        )}
      </div>
    </aside>
  );
}
