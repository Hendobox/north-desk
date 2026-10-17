import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { GAMES, type GameId } from "@/lib/games";
import { GAME_RULES } from "@/lib/rules";

export function RulesSheet({ gameId, visible, onClose }: { gameId: GameId; visible: boolean; onClose: () => void }) {
  const label = GAMES[gameId].label;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rules"
          onPress={onClose}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(12, 8, 28, 0.72)" }}
        />
        <View className="max-h-[80%] rounded-t-3xl bg-card px-5 pb-8 pt-5 dark:bg-card-deep">
          <Text className="font-display text-[28px] text-paper">{label} rules</Text>
          <ScrollView className="mt-4" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
            {GAME_RULES[gameId].map((line) => (
              <Text key={line} className="font-body text-[14px] leading-5 text-mist">
                {line}
              </Text>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="mt-4 items-center rounded-2xl bg-lime py-3">
            <Text className="font-bold text-[14px] text-lime-ink">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
