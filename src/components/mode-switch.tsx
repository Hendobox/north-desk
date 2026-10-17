import { Pressable, Text, View } from "react-native";

import { FUN_MODE_ONLY } from "@/config/features";
import type { PlayMode } from "@/lib/games";

interface ModeSwitchProps {
  value: PlayMode;
  onChange: (mode: PlayMode) => void;
}

export function ModeSwitch({ value, onChange }: ModeSwitchProps) {
  return (
    <View className="flex-row gap-1 rounded-2xl bg-card p-[5px] dark:bg-card-deep">
      <ModeChip label="Play for fun" active={FUN_MODE_ONLY || value === "fun"} onPress={() => onChange("fun")} />
      {FUN_MODE_ONLY ? null : (
        <ModeChip label="Play for funds" active={value === "funds"} onPress={() => onChange("funds")} />
      )}
    </View>
  );
}

function ModeChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className={`h-[38px] flex-1 items-center justify-center rounded-xl ${active ? "bg-violet" : "bg-card dark:bg-card-deep"}`}
    >
      <Text className={`font-bold text-[13px] ${active ? "text-paper" : "text-mist"}`}>{label}</Text>
    </Pressable>
  );
}
