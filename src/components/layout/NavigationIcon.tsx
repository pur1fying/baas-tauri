import { HouseIcon } from "@phosphor-icons/react/dist/csr/House";
import { CalendarCheckIcon } from "@phosphor-icons/react/dist/csr/CalendarCheck";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { GitBranchIcon } from "@phosphor-icons/react/dist/csr/GitBranch";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import type { PageKey } from "@/types/app";
import { normalizePageKey } from "@/shared/PageKey";

interface NavigationIconProps {
  page: PageKey;
  selected: boolean;
  size?: number;
  className?: string;
}

// Import each icon directly so development and production load only this family of six.
const navigationIcons = {
  home: HouseIcon,
  scheduler: CalendarCheckIcon,
  configuration: SlidersHorizontalIcon,
  autofight: GitBranchIcon,
  settings: GearSixIcon,
  plugins: PuzzlePieceIcon,
} satisfies Record<PageKey, typeof HouseIcon>;

/** Page selection changes weight within one icon family; focus never swaps its silhouette. */
export default function NavigationIcon({
  page,
  selected,
  size = 19,
  className,
}: NavigationIconProps) {
  const Icon = navigationIcons[normalizePageKey(page)];
  return (
    <Icon
      size={size}
      weight={selected ? "fill" : "regular"}
      color="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-navigation-icon={page}
      data-filled-navigation={selected ? page : undefined}
    />
  );
}
