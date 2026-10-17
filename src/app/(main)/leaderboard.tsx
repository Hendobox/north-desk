import { Info } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PlayerMark } from "@/components/player-mark";
import { Screen } from "@/components/screen";
import { useLeaderboard } from "@/hooks/use-catalog";
import { GAME_ORDER, GAMES, type GameId } from "@/lib/games";

const SCOPES = [
  { id: "week", label: "This week" },
  { id: "all_time", label: "All time" },
  { id: "friends", label: "Friends" },
] as const;

const standHeight = { 2: "h-[118px]", 1: "h-[145px]", 3: "h-[102px]" } as const;
const standTone = { 2: "text-cyan", 1: "text-gold", 3: "text-pink" } as const;

export default function LeaderboardScreen() {
  const [scope, setScope] = useState<(typeof SCOPES)[number]["id"]>("week");
  const [gameId, setGameId] = useState<GameId | null>(null);
  const board = useLeaderboard(scope, gameId ?? undefined);
  const data = board.data;

  return (
    <Screen edges={["top"]} header={<AppHeader eyebrow="Leaderboard" title="The crowd favourites" />}>
        <View className="flex-row gap-1 rounded-2xl bg-card p-[5px] dark:bg-card-deep">
          {SCOPES.map((item) => {
            const active = scope === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setScope(item.id)}
                className={`h-[35px] flex-1 items-center justify-center rounded-xl ${active ? "bg-violet" : ""}`}
              >
                <Text className={`font-bold text-[12px] ${active ? "text-paper" : "text-mist"}`} numberOfLines={1} adjustsFontSizeToFit>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row gap-1.5">
          <Pressable
            onPress={() => setGameId(null)}
            className={`h-8 flex-1 items-center justify-center rounded-full ${gameId === null ? "bg-lime" : "bg-card dark:bg-card-deep"}`}
          >
            <Text className={`font-bold text-[11px] ${gameId === null ? "text-lime-ink" : "text-mist"}`} numberOfLines={1} adjustsFontSizeToFit>
              All
            </Text>
          </Pressable>
          {GAME_ORDER.map((id) => {
            const active = gameId === id;
            return (
              <Pressable
                key={id}
                onPress={() => setGameId(id)}
                className={`h-8 flex-1 items-center justify-center rounded-full ${active ? "bg-lime" : "bg-card dark:bg-card-deep"}`}
              >
                <Text className={`font-bold text-[11px] ${active ? "text-lime-ink" : "text-mist"}`} numberOfLines={1} adjustsFontSizeToFit>
                  {GAMES[id].label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row items-center justify-between">
          <Text className="font-body text-[11px] text-mist">{data?.seasonLabel}</Text>
          <Text className="font-semibold text-[11px] text-lime">{data?.endsLabel}</Text>
        </View>
        <View className="h-[221px] flex-row items-end gap-2.5">
          {data && data.podium.length > 0 ? (
            data.podium.map((player) => (
              <View key={player.name} className="flex-1 items-center">
                <PlayerMark name={player.name} size={66} />
                <View
                  className={`${player.rank && standHeight[player.rank as 1 | 2 | 3] ? standHeight[player.rank as 1 | 2 | 3] : "h-[118px]"} -mt-3 w-full items-center gap-1 rounded-t-[20px] rounded-b-xl pt-5 ${
                    player.rank === 1 ? "bg-violet" : "bg-card dark:bg-card-deep"
                  }`}
                >
                  <Text className={`font-display text-[29px] ${player.rank && standTone[player.rank as 1 | 2 | 3] ? standTone[player.rank as 1 | 2 | 3] : "text-paper"}`}>
                    {player.rank === 1 ? "♛" : player.rank}
                  </Text>
                  <Text className="font-bold text-[14px] text-paper" numberOfLines={1}>
                    {player.name}
                  </Text>
                  <Text className={`font-semibold text-[12px] ${player.rank && standTone[player.rank as 1 | 2 | 3] ? standTone[player.rank as 1 | 2 | 3] : "text-paper"}`}>
                    {player.xp.toLocaleString("en-NG")} XP
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <Text className="flex-1 text-center font-body text-[13px] text-mist">{data?.emptyLabel ?? "No ranked games yet."}</Text>
          )}
        </View>
        <View className="gap-2">
          <View className="flex-row items-center justify-between px-3">
            <Text className="font-semibold text-[10px] text-mist">RANK / PLAYER</Text>
            <Text className="font-semibold text-[10px] text-mist">WEEKLY XP</Text>
          </View>
          {data?.rows.map((row) => (
            <View key={row.name} className="h-[53px] flex-row items-center gap-3 rounded-[14px] bg-card px-3.5 dark:bg-card-deep">
              <Text className="w-[22px] font-bold text-[15px] text-mist">{row.rank}</Text>
              {row.initial ? (
                <PlayerMark name={row.initial} size={32} />
              ) : (
                <PlayerMark name={row.name} size={32} />
              )}
              <Text className="flex-1 font-semibold text-[13px] text-paper">{row.name}</Text>
              <Text className="font-bold text-[14px] text-paper">{row.xp.toLocaleString("en-NG")}</Text>
            </View>
          ))}
        </View>
        {data ? (
          <View className="h-[63px] flex-row items-center gap-3 rounded-2xl border-[1.5px] border-lime bg-field px-3.5 dark:bg-field-deep">
            <Text className="font-extrabold text-[17px] text-lime">{data.you.rank ?? "—"}</Text>
            <PlayerMark name={data.you.name} size={36} />
            <View className="flex-1">
              <Text className="font-bold text-[13px] text-paper">{data.you.name}</Text>
              <Text className="font-body text-[10px] text-lime">{data.you.deltaLabel}</Text>
            </View>
            <Text className="font-extrabold text-[17px] text-lime">{data.you.xp.toLocaleString("en-NG")}</Text>
          </View>
        ) : null}
        <View className="flex-row items-start gap-2">
          <Info color="#beb3d4" size={16} />
          <Text className="flex-1 font-body text-[11px] leading-[16px] text-mist">
            Earn XP in fun and funds games. Rankings celebrate play, not spending. XP has no cash value.
          </Text>
        </View>
    </Screen>
  );
}
