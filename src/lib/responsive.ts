/** Layout numbers derived from the window, not from a 375×812 phone. */

export const FONT_CAP = 1.5;
export const TABLET_WIDTH = 600;
export const SMALL_WIDTH = 360;
export const BOARD_CAP_PHONE = 480;
export const BOARD_CAP_TABLET = 520;

export interface ScreenInsets {
  top: number;
  bottom: number;
}

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isSmall: boolean;
  isTablet: boolean;
  compact: boolean;
  scale: number;
  space: { small: number; medium: number; large: number };
  fontSize: { caption: number; body: number; title: number; hero: number };
  insets: ScreenInsets;
  gutter: number;
  boardSize: number;
  tabBarHeight: number;
  contentWidth: number;
  heroHeight: number;
  landscape: boolean;
}

export function scaleSize(width: number, size: number): number {
  const raw = width / 390;
  const isTablet = width >= TABLET_WIDTH;
  const scale = Math.min(isTablet ? 1.12 : 1.15, Math.max(0.88, raw));
  return Math.round(size * scale);
}

/** Tablet screens use a centered column. Phones use the full window. */
export function frameWidth(metrics: ResponsiveMetrics): number | null {
  return metrics.isTablet ? metrics.contentWidth : null;
}

export function responsiveMetrics(
  width: number,
  height: number,
  insets: ScreenInsets = { top: 0, bottom: 0 },
): ResponsiveMetrics {
  const isSmall = width < SMALL_WIDTH;
  const isTablet = width >= TABLET_WIDTH;
  const compact = width < 390;
  const raw = width / 390;
  const scale = Math.min(isTablet ? 1.12 : 1.15, Math.max(0.88, raw));
  const space = {
    small: Math.round(8 * scale),
    medium: Math.round(16 * scale),
    large: Math.round(24 * scale),
  };
  const fontSize = {
    caption: Math.round(11 * scale),
    body: Math.round(14 * scale),
    title: Math.round((compact ? 20 : 22) * Math.min(scale, 1.05)),
    hero: Math.round((isSmall ? 30 : 36) * Math.min(scale, 1.08)),
  };
  const gutter = isSmall ? 12 : isTablet ? 24 : 20;
  // Two avatar rows, the turn bar, and the header stay on screen with the board.
  const controlsHeight = 76 + 24 + 52 * 2 + 70 + 48 + 16;
  const availableHeight = height - insets.top - insets.bottom - controlsHeight;
  const cap = isTablet ? BOARD_CAP_TABLET : BOARD_CAP_PHONE;
  const boardSize = Math.floor(Math.max(96, Math.min(width - gutter * 2, availableHeight, cap)));
  const tabBarHeight = 52 + Math.max(insets.bottom, 8);
  const contentWidth = isTablet ? Math.min(width - gutter * 2, 760) : width;
  const heroHeight = Math.max(148, Math.min(isTablet ? 360 : 280, Math.round(height * (height < 700 ? 0.26 : 0.34))));

  return {
    width,
    height,
    isSmall,
    isTablet,
    compact,
    scale,
    space,
    fontSize,
    insets,
    gutter,
    boardSize,
    tabBarHeight,
    contentWidth,
    heroHeight,
    landscape: width > height,
  };
}
