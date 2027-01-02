export interface BadgeAnchor {
  top: number;
  right: number;
  height: number;
  left: number;
  viewportW: number;
}

export const BADGE_HEIGHT = 28;

/**
 * Computes the floating badge anchor immediately above the top-right edge of the active field.
 * Shared by FloatingBadge and IssuesDrawer so the drawer always opens attached to the badge.
 */
export function computeBadgeAnchor(
  fieldRect: DOMRect,
  estimatedBadgeWidth = 56
): BadgeAnchor {
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rawTop = fieldRect.top - BADGE_HEIGHT - 6;
  const belowTop = fieldRect.bottom + 6;
  const maxTop = Math.max(8, window.innerHeight - BADGE_HEIGHT - 8);
  // Prefer above the field; if the field sits near the top edge (rawTop < 8) and there is room
  // below, flip under the field instead of overlapping line 1 of text.
  const top =
    rawTop < 8 && belowTop <= maxTop
      ? Math.max(8, belowTop)
      : Math.max(8, Math.min(maxTop, rawTop));
  let right = Math.max(
    12,
    Math.min(viewportW - estimatedBadgeWidth - 8, viewportW - fieldRect.right + 4)
  );

  // Avoid colliding with small buttons immediately above the field's top-right corner
  // while staying right of any left-aligned labels or tabs.
  const minAllowedLeft = Math.min(
    fieldRect.left + Math.max(96, fieldRect.width * 0.45),
    fieldRect.right - estimatedBadgeWidth
  );
  for (let step = 0; step < 3; step++) {
    const curRightEdge = viewportW - right;
    const sampleX = Math.max(8, Math.min(viewportW - 8, curRightEdge - estimatedBadgeWidth / 2));
    const sampleY = Math.max(8, Math.min(window.innerHeight - 8, top + BADGE_HEIGHT / 2));
    const hitEl = document.elementFromPoint(sampleX, sampleY);
    const blockingCtrl =
      hitEl && hitEl.id !== 'msc-shadow-host'
        ? hitEl.closest('button, a, [role="button"], [role="tab"], input, select')
        : null;
    if (!blockingCtrl) break;
    const ctrlRect = blockingCtrl.getBoundingClientRect();
    const nudgedLeft = ctrlRect.left - 8 - estimatedBadgeWidth;
    if (nudgedLeft < minAllowedLeft) break;
    right = Math.max(12, viewportW - (ctrlRect.left - 8));
  }

  return {
    top,
    right,
    height: BADGE_HEIGHT,
    left: viewportW - right - estimatedBadgeWidth,
    viewportW,
  };
}
