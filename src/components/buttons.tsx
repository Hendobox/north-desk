import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";

interface ButtonProps {
  label: string;
  onPress: () => void;
  icon?: ReactNode;
  disabled?: boolean;
}

export function PrimaryButton({ label, onPress, icon, disabled = false }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`min-h-[54px] flex-row items-center justify-center gap-2.5 rounded-2xl bg-lime px-4 py-3 active:opacity-90 ${disabled ? "opacity-50" : ""}`}
    >
      <Text className="min-w-0 flex-1 text-center font-bold text-[15px] text-lime-ink" numberOfLines={2}>
        {label}
      </Text>
      {icon}
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-[54px] items-center justify-center rounded-2xl bg-field px-4 py-3 active:opacity-90 dark:bg-field-deep"
    >
      <Text className="text-center font-bold text-[15px] text-paper" numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}
