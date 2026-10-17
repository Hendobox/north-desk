import { Tabs } from "expo-router";
import { Gamepad2, Trophy, UserRound, Wallet } from "lucide-react-native";

import { useAppLayout } from "@/lib/layout";
import { useAuth } from "@/providers/auth-provider";

export default function MainLayout() {
  const { ready } = useAuth();
  const { tabBarHeight, insets } = useAppLayout();
  const tabPaddingBottom = Math.max(insets.bottom, 8);
  if (!ready) {
    return null;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#b3f36b",
        tabBarInactiveTintColor: "#beb3d4",
        tabBarStyle: {
          backgroundColor: "#251b45",
          borderTopWidth: 0,
          height: tabBarHeight,
          paddingTop: 6,
          paddingBottom: tabPaddingBottom,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontFamily: "Inter_700Bold",
        },
      }}
    >
      <Tabs.Screen
        name="lobby"
        options={{
          title: "Lobby",
          tabBarIcon: ({ color, size }) => <Gamepad2 color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: "Ranks",
          tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          title: "Wallet",
          tabBarIcon: ({ color, size }) => <Wallet color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => <UserRound color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}
