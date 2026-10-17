import type { ReactNode } from "react";
import { View } from "react-native";

import { useAppLayout } from "@/lib/layout";
import { frameWidth } from "@/lib/responsive";

export function AppFrame({ children }: { children: ReactNode }) {
  const layout = useAppLayout();
  const column = frameWidth(layout);

  if (column === null) {
    return <View className="flex-1 bg-ink dark:bg-ink-deep">{children}</View>;
  }

  return (
    <View className="flex-1 items-center bg-ink dark:bg-ink-deep">
      <View style={{ width: column, maxWidth: "100%", flex: 1 }}>{children}</View>
    </View>
  );
}
