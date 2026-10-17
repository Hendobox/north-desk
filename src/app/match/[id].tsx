import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { LiveChess } from "@/components/live-chess";
import { LiveDraft } from "@/components/live-draft";
import { LiveLudo } from "@/components/live-ludo";
import { LiveWhot } from "@/components/live-whot";
import { Screen } from "@/components/screen";
import { useProfile } from "@/hooks/use-catalog";
import type { FundsPlay } from "@/games/queue/protocol";
import { GAMES, isGameId, type GameId } from "@/lib/games";
import { useSessionStore } from "@/stores/session-store";

export default function LiveMatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const draft = useSessionStore((state) => state.matchDraft);
  const fundsMatch = useSessionStore((state) => state.fundsMatch);
  const previewGame = id?.startsWith("preview-") ? id.replace("preview-", "") : null;
  const gameId: GameId = previewGame && isGameId(previewGame) ? previewGame : draft.gameId;
  const players = draft.playerCount;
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

  if (!previewGame && gameId === "ludo" && draft.playMode === "fun") {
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
          eyebrow={`${GAMES[gameId].label}`}
          title="This table is not open"
          showBack
          gameId={gameId}
        />
      }
    >
      <View className="gap-2 rounded-3xl bg-card px-5 py-8 dark:bg-card-deep">
        <Text className="font-display text-[24px] text-paper">{GAMES[gameId].label}</Text>
        <Text className="font-body text-[13px] leading-5 text-mist">
          There is no recorded match on this screen. Open a live table from the lobby to play.
        </Text>
      </View>
    </Screen>
  );
}
