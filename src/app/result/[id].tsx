import { router, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { GAMES, isGameId } from "@/lib/games";
import { fetchMatchRecord } from "@/services/match-record";

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const matchId = Array.isArray(id) ? id[0] : id;
  const record = useQuery({
    queryKey: ["match-record", matchId],
    queryFn: () => fetchMatchRecord(matchId ?? ""),
    enabled: Boolean(matchId),
  });
  const match = record.data;
  const gameLabel = match && isGameId(match.gameId) ? GAMES[match.gameId].label : "Match";

  return (
    <Screen header={<AppHeader eyebrow="Result" title={match ? gameLabel : "No result"} showBack />}>
      {!match ? (
        <View className="gap-3 rounded-3xl bg-card px-5 py-8 dark:bg-card-deep">
          <Text className="font-display text-[24px] text-paper">
            {record.isLoading ? "Loading the result" : "That result is not in the database"}
          </Text>
          <Text className="font-body text-[13px] leading-5 text-mist">
            Finished tables show the players, stake, and fee that were recorded. Nothing is filled in from a sample.
          </Text>
        </View>
      ) : (
        <View className="gap-3 rounded-3xl bg-card px-5 py-6 dark:bg-card-deep">
          <Text className="font-display text-[24px] text-paper">
            {match.winnerName ? `${match.winnerName} won` : `Status: ${match.status}`}
          </Text>
          <Text className="font-body text-[13px] text-mist">
            {match.mode === "fun" ? "Play for fun" : `${match.stakePc.toLocaleString("en-NG")} PC stake`} · Fee {match.feePc.toLocaleString("en-NG")} PC · {match.status}
          </Text>
          {match.players.map((player) => (
            <Text key={`${player.seat}-${player.name}`} className="font-semibold text-[13px] text-paper">
              Seat {player.seat + 1} · {player.name}
              {player.result ? ` · ${player.result}` : ""}
            </Text>
          ))}
        </View>
      )}
      <PrimaryButton label="Back to the lobby" onPress={() => router.replace("/lobby")} />
    </Screen>
  );
}
