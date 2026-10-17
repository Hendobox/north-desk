import { router } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

interface SafetyLinkProps {
  note?: string;
}

export function SafetyLink({ note }: SafetyLinkProps) {
  return (
    <View className="items-center gap-1.5 py-2">
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/responsible-gaming")}
        className="flex-row items-center gap-1.5"
      >
        <ShieldCheck color="#beb3d4" size={14} />
        <Text className="font-semibold text-[11px] text-mist">Limits & responsible gaming</Text>
      </Pressable>
      {note ? <Text className="text-center font-body text-[10px] leading-4 text-mist">{note}</Text> : null}
    </View>
  );
}
