export interface NotificationPanelAnchor {
  left: number;
  right: number;
  bottom: number;
}

export interface NotificationPanelPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

const VIEWPORT_GUTTER = 8;
const PANEL_GAP = 8;
const PANEL_MAX_WIDTH = 416;

/**
 * Physical viewport coordinates are deliberate here. Logical inline offsets
 * change sides with dir=rtl, and a fixed panel nested in the blurred admin
 * header is positioned against that header instead of the viewport. The
 * component portals the panel to body and clamps this rectangle so neither
 * RTL nor LTR can push it outside the visible viewport.
 */
export function notificationPanelPosition(
  anchor: NotificationPanelAnchor,
  viewportWidth: number,
  viewportHeight: number,
  direction: "ltr" | "rtl" = "ltr",
): NotificationPanelPosition {
  const availableWidth = Math.max(0, viewportWidth - VIEWPORT_GUTTER * 2);
  const width = Math.min(PANEL_MAX_WIDTH, availableWidth);
  // English/LTR opens leftward from the bell's right edge. Arabic/RTL is
  // the mirror image and opens rightward from the bell's left edge. The
  // clamp below then guarantees the whole panel stays in the viewport, so
  // opening it can never create horizontal scrolling.
  const preferredLeft = direction === "rtl" ? anchor.left : anchor.right - width;
  const maxLeft = Math.max(VIEWPORT_GUTTER, viewportWidth - VIEWPORT_GUTTER - width);
  const left = Math.min(Math.max(preferredLeft, VIEWPORT_GUTTER), maxLeft);
  const preferredTop = anchor.bottom + PANEL_GAP;
  const maxTop = Math.max(VIEWPORT_GUTTER, viewportHeight - VIEWPORT_GUTTER - 160);
  const top = Math.min(Math.max(preferredTop, VIEWPORT_GUTTER), maxTop);

  return {
    left,
    top,
    width,
    maxHeight: Math.max(160, viewportHeight - top - VIEWPORT_GUTTER),
  };
}
