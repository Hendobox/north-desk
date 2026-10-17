import { router, useLocalSearchParams } from "expo-router";
import { Dice5, Lightbulb } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { AppImage, images, type AvatarKey } from "@/components/app-image";
import { PlayerMark } from "@/components/player-mark";
import { LiveChess } from "@/components/live-chess";
import { LiveDraft } from "@/components/live-draft";
import { LiveLudo } from "@/components/live-ludo";
import { LiveWhot } from "@/components/live-whot";
import { LudoBoard } from "@/components/ludo-board";
import { SafetyLink } from "@/components/safety-link";
import { Screen } from "@/components/screen";
import { useProfile } from "@/hooks/use-catalog";
import type { FundsPlay } from "@/games/queue/protocol";
import { GAMES, isGameId, type GameId } from "@/lib/games";
import { useResponsive } from "@/lib/layout";
import { hintLines, livePlayers, reactionEmojis } from "@/mocks/fixtures";
import { useSessionStore } from "@/stores/session-store";

const tones = {
  pink: "text-pink",
  cyan: "text-cyan",
  gold: "text-gold",
  lime: "text-lime",
} as const;

export default function LiveMatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const draft = useSessionStore((state) => state.matchDraft);
  const fundsMatch = useSessionStore((state) => state.fundsMatch);
  const previewGame = id?.startsWith("preview-") ? id.replace("preview-", "") : null;
  const gameId: GameId = previewGame && isGameId(previewGame) ? previewGame : draft.gameId;
  const showLudo = !previewGame && gameId === "ludo";
  const [reaction, setReaction] = useState<string | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [tipNote, setTipNote] = useState<string | null>(null);
  const stake = draft.stakePc;
  const players = draft.playerCount;
  const winner = Math.round(stake * players * 0.95);
  const { isSmall } = useResponsive();
  const profile = useProfile();
  const youName = profile.data?.displayName.split(" ")[0] ?? "You";
  const routeId = Array.isArray(id) ? id[0] : id;
  const funds: FundsPlay | null = fundsMatch && routeId === fundsMatch.roomId ? fundsMatch : null;

  if (funds?.gameId === "ludo") {
    return <LiveLudo youName={youName} playerCount={funds.playerCount} funds={funds} />;
  }
  if (funds?.gameId === "chess") {
    return <LiveChess youName={youName} funds={funds} />;
  }
  if (funds?.gameId === "whot") {
    return <LiveWhot youName={youName} playerCount={funds.playerCount} funds={funds} />;
  }
  if (funds?.gameId === "draft") {
    return <LiveDraft youName={youName} funds={funds} />;
  }

  if (showLudo && draft.playMode === "fun") {
    return <LiveLudo youName={youName} playerCount={players} />;
  }

  if (!previewGame && gameId === "chess" && draft.playMode === "fun") {
    return <LiveChess youName={youName} />;
  }

  if (!previewGame && gameId === "whot" && draft.playMode === "fun") {
    return <LiveWhot youName={youName} playerCount={players} />;
  }

  if (!previewGame && gameId === "draft" && draft.playMode === "fun") {
    return <LiveDraft youName={youName} />;
  }

  return (
    <Screen
      header={
        <AppHeader
          eyebrow={showLudo ? "Live · Table L-204" : `${GAMES[gameId].label} · Preview`}
          title={showLudo ? "Ludo after hours" : `${GAMES[gameId].label} table`}
          showBack
          gameId={gameId}
        />
      }
    >
        <View className="flex-row items-center justify-between">
          <Text className="font-body text-[11px] text-mist">
            {players} players · {draft.playMode === "fun" ? "Play for fun" : `${stake} PC each`}
          </Text>
          <Text className="font-bold text-[12px] text-lime">
            {draft.playMode === "fun" ? "No stake" : `Winner: ${winner} PC`}
          </Text>
        </View>
        <View className="flex-row gap-3">
          {livePlayers.top.map((player) => (
            <PlayerChip key={player.name} {...player} />
          ))}
        </View>
        {showLudo ? (
          <LudoBoard />
        ) : (
          <View className="items-center justify-center gap-2 rounded-3xl bg-card px-6 py-16 dark:bg-card-deep">
            <Text className="font-display text-[28px] text-paper">{GAMES[gameId].label}</Text>
            <Text className="text-center font-body text-[13px] leading-5 text-mist">
              The table is set. This build does not run {GAMES[gameId].label} rules.
            </Text>
          </View>
        )}
        <View className="flex-row gap-3">
          {livePlayers.bottom.map((player) => (
            <PlayerChip
              key={player.name}
              {...player}
              name={player.active ? `${youName} · You` : player.name}
            />
          ))}
        </View>
        <View className="min-h-[62px] flex-row items-center gap-3 rounded-2xl bg-lime px-4 py-3">
          <View className="min-w-0 flex-1">
            <Text className="font-display text-[22px] text-lime-ink" numberOfLines={2}>
              {youName}, it’s your turn!
            </Text>
            <Text className="font-body text-[11px] text-lime-ink">Roll the dice · 00:18 remaining</Text>
          </View>
          <View className="h-11 w-11 items-center justify-center rounded-xl bg-white">
            <Dice5 color="#193016" size={30} />
          </View>
        </View>
        <View className="gap-1.5">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="font-body text-[10px] uppercase leading-3 text-mist">
              Send some{"\n"}good vibes
            </Text>
            {reactionEmojis.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={`Send ${emoji}`}
                onPress={() => setReaction(emoji)}
                className="items-center justify-center rounded-[14px] bg-card dark:bg-card-deep"
                style={{ height: isSmall ? 36 : 42, width: isSmall ? 36 : 42 }}
              >
                <Text className="text-[23px]">{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <Text className="font-body text-[10px] text-mist">
            {reaction ? `You sent ${reaction}. No coins moved.` : "All reactions are free · No coin cost"}
          </Text>
        </View>
        <View className="flex-row items-center justify-between">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tips to win"
            onPress={() => setHintIndex((current) => (current === null ? 0 : (current + 1) % hintLines.length))}
            className="h-9 flex-row items-center gap-1.5 rounded-xl bg-card px-3 dark:bg-card-deep"
          >
            <Lightbulb color="#ffd36e" size={16} />
            <Text className="font-bold text-[12px] text-gold">Tips to win</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Table chat"
            onPress={() => setTipNote("Tip noted on this device. No coins moved.")}
          >
            <Text className="font-bold text-[12px] text-mist">Table chat · 3</Text>
          </Pressable>
        </View>
        {hintIndex !== null ? <Text className="font-body text-[12px] text-gold">{hintLines[hintIndex]}</Text> : null}
        {tipNote ? <Text className="font-body text-[12px] text-mist">{tipNote}</Text> : null}
        <View className="flex-row justify-center gap-6">
          <Pressable accessibilityRole="button" onPress={() => router.push("/result/win")}>
            <Text className="font-semibold text-[12px] text-lime">Preview win</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/result/loss")}>
            <Text className="font-semibold text-[12px] text-mist">Preview loss</Text>
          </Pressable>
        </View>
        <SafetyLink />
    </Screen>
  );
}

function PlayerChip({
  name,
  detail,
  tone,
  avatar,
  active = false,
}: {
  name: string;
  detail: string;
  tone: keyof typeof tones;
  avatar?: AvatarKey;
  active?: boolean;
}) {
  return (
    <View className={`min-w-0 flex-1 flex-row items-center gap-2 rounded-[14px] ${active ? "bg-field p-1.5 dark:bg-field-deep" : ""}`}>
      {avatar ? (
        <AppImage source={images[avatar]} className="h-[38px] w-[38px] rounded-full" alt={name} />
      ) : (
        <PlayerMark name={name} size={38} />
      )}
      <View className="min-w-0 flex-1">
        <Text className="font-bold text-[12px] text-paper" numberOfLines={1}>
          {name}
        </Text>
        <Text className={`font-body text-[10px] ${tones[tone]}`} numberOfLines={1}>
          {detail}
        </Text>
      </View>
    </View>
  );
}
