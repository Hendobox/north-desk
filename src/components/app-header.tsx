import { router } from "expo-router";
import { ChevronLeft, CircleHelp } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { ArenathronMark } from "@/components/arenathron-mark";
import { RulesSheet } from "@/components/rules-sheet";
import { GAMES, type GameId } from "@/lib/games";
import { useAppLayout } from "@/lib/layout";

interface AppHeaderProps {
  eyebrow: string;
  title: string;
  onBack?: () => void;
  showBack?: boolean;
  gameId?: GameId;
}

export function AppHeader({ eyebrow, title, onBack, showBack = false, gameId }: AppHeaderProps) {
  const { gutter, fontSize, compact } = useAppLayout();
  const [rulesOpen, setRulesOpen] = useState(false);
  const helpLabel = gameId ? `${GAMES[gameId].label} rules` : "Responsible gaming";

  return (
    <View className="min-h-[68px] flex-row items-center gap-3 py-2" style={{ paddingHorizontal: gutter }}>
      {showBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack ?? (() => router.back())}
          className="h-10 w-10 items-center justify-center rounded-[14px] bg-card dark:bg-card-deep"
        >
          <ChevronLeft color="#fcfaff" size={22} />
        </Pressable>
      ) : (
        <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-[12px] bg-ink-deep">
          <ArenathronMark size={32} />
        </View>
      )}
      <View className="min-w-0 flex-1">
        <Text className="font-bold text-[10px] uppercase text-lime" numberOfLines={1}>
          {eyebrow}
        </Text>
        <Text className="font-display text-paper" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: compact ? fontSize.title : fontSize.title + 3 }}>
          {title}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={helpLabel}
        onPress={() => {
          if (gameId) setRulesOpen(true);
          else router.push("/responsible-gaming");
        }}
        className="h-8 w-8 items-center justify-center"
      >
        <CircleHelp color="#beb3d4" size={20} />
      </Pressable>
      {gameId ? <RulesSheet gameId={gameId} visible={rulesOpen} onClose={() => setRulesOpen(false)} /> : null}
    </View>
  );
}
