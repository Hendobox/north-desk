import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { responsiveMetrics, scaleSize, type ResponsiveMetrics } from "@/lib/responsive";

export function useResponsive(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return responsiveMetrics(width, height, { top: insets.top, bottom: insets.bottom });
}

/** Existing screens read this. It is the same measurement as useResponsive. */
export function useAppLayout() {
  return useResponsive();
}

export function useScale() {
  const { width } = useWindowDimensions();
  return (size: number) => scaleSize(width, size);
}
