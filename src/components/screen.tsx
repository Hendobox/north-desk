import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { useAppLayout } from "@/lib/layout";

interface ScreenProps {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
}

export function Screen({
  children,
  header,
  footer,
  scroll = true,
  edges = ["top", "bottom"],
}: ScreenProps) {
  const { gutter, tabBarHeight, space } = useAppLayout();
  const clearsTabBar = !edges.includes("bottom");

  return (
    <SafeAreaView className="flex-1 bg-ink dark:bg-ink-deep" edges={edges} style={{ width: "100%", overflow: "hidden" }}>
      {header}
      {scroll ? (
        <ScrollView
          className="flex-1"
          horizontal={false}
          alwaysBounceHorizontal={false}
          style={{ width: "100%" }}
          contentContainerStyle={{
            gap: space.medium,
            paddingHorizontal: gutter,
            paddingTop: space.small,
            paddingBottom: clearsTabBar ? tabBarHeight + space.medium : space.large,
            width: "100%",
            maxWidth: "100%",
          }}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View
          className="min-h-0 w-full flex-1"
          style={{ gap: space.small, paddingHorizontal: gutter, paddingTop: space.small, paddingBottom: space.medium }}
        >
          {children}
        </View>
      )}
      {footer}
    </SafeAreaView>
  );
}
