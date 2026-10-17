import { router } from "expo-router";
import { ArrowUpRight, ChevronRight, Plus, Radio } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { FUN_MODE_ONLY } from "@/config/features";

import { AppHeader } from "@/components/app-header";
import { AppImage, images } from "@/components/app-image";
import { PlayerMark } from "@/components/player-mark";
import { ModeSwitch } from "@/components/mode-switch";
import { SafetyLink } from "@/components/safety-link";
import { Screen } from "@/components/screen";
import { formatPc, GAMES, type GameId, type PlayMode } from "@/lib/games";
import { useLivePresence, useProfile, useWallet } from "@/hooks/use-catalog";
import { presenceLine } from "@/services/presence";
import { useAuth } from "@/providers/auth-provider";
import { useSessionStore } from "@/stores/session-store";

const art = {
  ludo: images.ludo,
  chess: images.chess,
  whot: images.whot,
  draft: images.draft,
} as const;

export default function LobbyScreen() {
  const { session } = useAuth();
  const playMode = useSessionStore((state) => state.playMode);
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const profile = useProfile();
  const wallet = useWallet();
  const presence = useLivePresence();
  const [inviteNote, setInviteNote] = useState<string | null>(null);
  const firstName = profile.data?.displayName.split(" ")[0];
  const fundsLabel = profile.data?.verified ? "Verified ✓" : profile.data?.ageConfirmed ? "Age confirmed" : "Fun play";
  const shownMode: PlayMode = FUN_MODE_ONLY ? "fun" : playMode;
  useEffect(() => {
    if (FUN_MODE_ONLY && playMode !== "fun") setPlayMode("fun");
  }, [playMode, setPlayMode]);
  const chooseMode = (mode: PlayMode) => {
    if (FUN_MODE_ONLY) {
      setPlayMode("fun");
      return;
    }
    if (mode === "funds" && !session) {
      router.push("/sign-in?intent=funds" as "/");
      return;
    }
    setPlayMode(mode);
  };

  return (
    <Screen
      edges={["top"]}
      header={<AppHeader eyebrow="Arenathron · Game night starts here" title={firstName ? `Let’s play, ${firstName}!` : "Let’s play"} />}
    >
        {shownMode === "funds" ? (
          <View className="flex-row items-center gap-3 rounded-3xl bg-card p-4 dark:bg-card-deep">
            <PlayerMark name={profile.data?.displayName ?? "You"} size={46} />
            <View className="flex-1">
              <Text className="font-body text-[11px] text-mist">Your funds · {fundsLabel}</Text>
              <Text className="font-extrabold text-[23px] text-paper">
                {formatPc(wallet.data?.balancePc ?? 0)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add funds"
              onPress={() => router.push("/wallet")}
              className="h-10 w-10 items-center justify-center rounded-[14px] bg-lime"
            >
              <Plus color="#193016" size={22} />
            </Pressable>
          </View>
        ) : null}
        <ModeSwitch value={shownMode} onChange={chooseMode} />
        <View className="flex-row items-center justify-between">
          <Text className="font-display-extra text-[21px] text-paper">Pick your classic</Text>
          <Text className="font-body text-[11px] text-lime">
            {shownMode === "fun" ? "No stakes. Just fun." : "Stakes apply."}
          </Text>
        </View>
        <View className="gap-3">
          <View className="flex-row gap-3">
            <GameCard gameId="ludo" />
            <GameCard gameId="chess" />
          </View>
          <View className="flex-row gap-3">
            <GameCard gameId="whot" />
            <GameCard gameId="draft" />
          </View>
        </View>
        <Pressable
          onPress={() => router.push("/spectate")}
          className="flex-row items-center gap-3 rounded-3xl bg-violet p-4"
        >
          <Radio color="#fcfaff" size={30} />
          <View className="flex-1">
            <Text className="font-display-extra text-[18px] text-paper">Front-row game night</Text>
            <Text className="font-body text-[11px] text-paper">
              {FUN_MODE_ONLY ? "Live tables · Watch a match" : "Live funds tables · Back a seated player"}
            </Text>
          </View>
          <ChevronRight color="#fcfaff" size={22} />
        </Pressable>
        <View className="flex-row items-center gap-2">
          <View className="h-[7px] w-[7px] rounded-full bg-lime" />
          <Text className="font-body text-[12px] text-mist">
            {!presence.isFetched
              ? "Checking live tables"
              : presenceLine(presence.data?.names ?? [], presence.data?.readable ?? false)}
          </Text>
          <Pressable onPress={() => setInviteNote("Invites stay on this device for now.")}>
            <Text className="font-bold text-[12px] text-lime">Invite +</Text>
          </Pressable>
        </View>
        {inviteNote ? <Text className="font-body text-[11px] text-gold">{inviteNote}</Text> : null}
        {shownMode === "funds" ? <SafetyLink /> : null}
    </Screen>
  );
}

function GameCard({ gameId }: { gameId: GameId }) {
  const game = GAMES[gameId];
  const presence = useLivePresence();
  const online = presence.data?.byGame[gameId] ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={game.label}
      onPress={() => router.push(`/match-setup/${gameId}`)}
      className="flex-1 overflow-hidden rounded-3xl bg-card dark:bg-card-deep"
    >
      <AppImage source={art[gameId]} className="aspect-[2/1] w-full" alt={game.label} />
      <View className="gap-0.5 p-3">
        <View className="flex-row items-center justify-between">
          <Text className="min-w-0 flex-1 font-display text-[20px] text-paper" numberOfLines={1}>
            {game.label}
          </Text>
          <ArrowUpRight color="#fcfaff" size={16} />
        </View>
        <Text className="font-body text-[11px] text-mist" numberOfLines={2}>
          {game.playersLabel} · {!presence.isFetched ? "…" : presence.data?.readable === false ? "—" : online} online
        </Text>
      </View>
    </Pressable>
  );
}
