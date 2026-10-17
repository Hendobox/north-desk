import { Modal, Pressable, Text, View } from "react-native";

import { PrimaryButton } from "@/components/buttons";

export function lockSentence(lockedUntil: string | null): string {
  if (!lockedUntil) return "";
  const when = new Date(lockedUntil);
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) return "";
  const label = when.toLocaleString("en-GB", {
    timeZone: "Africa/Lagos",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `Staked play is locked until ${label} WAT because of repeated disconnects. Fun mode is still open.`;
}

export function StakeWarningModal({
  warning,
  onContinue,
  onClose,
}: {
  warning: string | null;
  onContinue: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={Boolean(warning)} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/70 px-6">
        <View className="w-full max-w-[420px] gap-3 rounded-3xl bg-card p-5 dark:bg-card-deep">
          <Text className="font-display text-[24px] text-paper">Before you stake</Text>
          <Text className="font-body text-[14px] leading-5 text-paper">{warning}</Text>
          <PrimaryButton label="I understand, find a match" onPress={onContinue} />
          <Pressable onPress={onClose} className="items-center py-2">
            <Text className="font-semibold text-[13px] text-mist">Not now</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
