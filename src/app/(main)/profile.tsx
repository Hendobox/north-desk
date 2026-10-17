import { router } from "expo-router";
import { ChevronRight, Circle, Crown, Dice5, Layers, Settings, ShieldCheck, Trophy, UserRound, Users } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PlayerMark } from "@/components/player-mark";
import { Screen } from "@/components/screen";
import { useGameStats, useProfile } from "@/hooks/use-catalog";
import { queryClient } from "@/lib/query-client";
import { GAMES, type GameId } from "@/lib/games";
import { signOut } from "@/services/auth";

const marks: Record<GameId, { color: string; icon: typeof Dice5 }> = {
  ludo: { color: "#f65ea9", icon: Dice5 },
  chess: { color: "#8857f2", icon: Crown },
  whot: { color: "#54d8e8", icon: Layers },
  draft: { color: "#ffd36e", icon: Circle },
};

export default function ProfileScreen() {
  const profile = useProfile();
  const stats = useGameStats();
  const player = profile.data;

  return (
    <Screen edges={["top"]} header={<AppHeader eyebrow="Profile" title="Your player card" />}>
        <View className="items-center gap-2 py-2">
          <PlayerMark name={player?.displayName ?? "Player"} size={88} />
          <Text className="px-2 text-center font-display text-[29px] text-paper" numberOfLines={1} adjustsFontSizeToFit>
            {player?.displayName ?? "Player"}
          </Text>
          <Text className="px-2 text-center font-body text-[12px] text-mist" numberOfLines={2}>
            {player?.handle ?? "@player"} · {player?.city ?? "Location not set"} · {player?.joinedLabel ?? ""}
          </Text>
          <View className="flex-row flex-wrap justify-center gap-1.5 px-2">
            <Badge label={player?.verified ? "VERIFIED ✓" : player?.ageConfirmed ? "AGE CONFIRMED" : "FUN PLAY"} tone={player?.verified || player?.ageConfirmed ? "text-lime" : "text-mist"} />
            <Badge label={`LEVEL ${player?.level ?? 1} · ${(player?.levelLabel ?? "New player").toUpperCase()}`} tone="text-gold" />
          </View>
        </View>
        <View className="flex-row gap-2.5">
          <Stat value={String(player?.gamesPlayed ?? 0)} label="Games" />
          <Stat value={String(player?.wins ?? 0)} label="Wins" />
          <Stat value={player?.winRateLabel ?? "0%"} label="Win rate" />
        </View>
        <View className="gap-3 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-start justify-between">
            <Text className="font-display-extra text-[20px] text-paper">Your classics</Text>
            <Text className="font-body text-[10px] text-mist">WINS / PLAYED</Text>
          </View>
          {(stats.data ?? []).map((stat) => {
            const mark = marks[stat.gameId];
            const Icon = mark.icon;
            return (
              <View key={stat.gameId} className="flex-row items-center gap-2.5">
                <View style={{ backgroundColor: mark.color }} className="h-[26px] w-[26px] items-center justify-center rounded-lg">
                  <Icon color="#171033" size={16} />
                </View>
                <Text className="flex-1 font-semibold text-[13px] text-paper">{GAMES[stat.gameId].label}</Text>
                <Text className="font-bold text-[13px] text-mist">
                  {stat.wins} / {stat.played}
                </Text>
              </View>
            );
          })}
        </View>
        <Pressable
          onPress={() => router.push("/leaderboard")}
          className="flex-row items-center gap-3 rounded-2xl bg-violet p-4"
        >
          <Trophy color="#fcfaff" size={26} />
          <View className="flex-1">
            <Text className="font-bold text-[14px] text-paper">
              {player?.weeklyRank ? `#${player.weeklyRank} this week` : "Unranked this week"} · {(player?.weeklyXp ?? 0).toLocaleString("en-NG")} XP
            </Text>
            <Text className="font-body text-[10px] text-paper">XP is for ranking only. No cash value.</Text>
          </View>
          <ChevronRight color="#fcfaff" size={18} />
        </Pressable>
        <View className="gap-3">
          <SettingsRow icon={ShieldCheck} label="Responsible gaming & limits" onPress={() => router.push("/responsible-gaming")} />
          <SettingsRow icon={Users} label="Your referral code" onPress={() => router.push("/referral")} />
          <SettingsRow icon={Settings} label="Account, privacy & eligibility" onPress={() => router.push("/age-verification")} />
          <SettingsRow
            icon={UserRound}
            label="Sign out"
            onPress={async () => {
              await signOut();
              queryClient.clear();
              router.replace("/");
            }}
          />
        </View>
    </Screen>
  );
}

function Badge({ label, tone }: { label: string; tone: string }) {
  return (
    <View className="rounded-full bg-field px-2.5 py-1.5 dark:bg-field-deep">
      <Text className={`font-bold text-[11px] ${tone}`}>{label}</Text>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center gap-1 rounded-2xl bg-card p-4 dark:bg-card-deep">
      <Text className="font-display text-[27px] text-lime">{value}</Text>
      <Text className="font-body text-[11px] text-mist">{label}</Text>
    </View>
  );
}

function SettingsRow({
  icon: Icon,
  label,
  onPress,
}: {
  icon: typeof ShieldCheck;
  label: string;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} className="flex-row items-center gap-2.5">
      <Icon color="#fcfaff" size={18} />
      <Text className="flex-1 font-body text-[12px] text-paper">{label}</Text>
      <ChevronRight color="#beb3d4" size={16} />
    </Pressable>
  );
}
