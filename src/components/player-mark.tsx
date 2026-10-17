import { View, Text } from "react-native";

export function PlayerMark({ name, size = 46 }: { name: string; size?: number }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <View
      style={{ height: size, width: size }}
      className="items-center justify-center rounded-full bg-lime"
    >
      <Text className="font-display text-lime-ink" style={{ fontSize: Math.max(14, size * 0.38) }}>
        {initial}
      </Text>
    </View>
  );
}
