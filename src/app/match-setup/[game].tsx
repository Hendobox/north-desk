import { zodResolver } from "@hookform/resolvers/zod";
import { router, useLocalSearchParams } from "expo-router";
import { Users, UsersRound } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { FUN_MODE_ONLY } from "@/config/features";
import { PrimaryButton } from "@/components/buttons";
import { ModeSwitch } from "@/components/mode-switch";
import { SafetyLink } from "@/components/safety-link";
import { Screen } from "@/components/screen";
import {
  formatNairaFromPc,
  formatPc,
  GAME_ORDER,
  GAMES,
  isGameId,
  STAKE_OPTIONS,
  summarizeStake,
  type GameId,
} from "@/lib/games";
import { matchSetupSchema, type MatchSetupValues } from "@/schemas/forms";
import { isExcludedUntil } from "@/lib/dates";
import { StakeWarningModal, lockSentence } from "@/components/stake-warning";
import { useWallet, useAgeStatus, useDisconnectNotice } from "@/hooks/use-catalog";
import { useSessionStore } from "@/stores/session-store";

export default function MatchSetupScreen() {
  const params = useLocalSearchParams<{ game: string }>();
  const routeGame: GameId = isGameId(params.game ?? "") ? params.game as GameId : "ludo";
  const age = useAgeStatus();
  const ageConfirmed = age.data?.confirmed ?? false;
  const excluded = isExcludedUntil(age.data?.excludedUntil ?? null);
  const saveMatchDraft = useSessionStore((state) => state.saveMatchDraft);
  const seenWarning = useSessionStore((state) => state.seenDisconnectWarning);
  const acknowledgeWarning = useSessionStore((state) => state.acknowledgeDisconnectWarning);
  const disconnectNotice = useDisconnectNotice();
  const [warning, setWarning] = useState<string | null>(null);
  const [hold, setHold] = useState<string | null>(null);
  const storedMode = useSessionStore((state) => state.playMode);
  const wallet = useWallet();
  const { handleSubmit, watch, setValue, formState } = useForm<MatchSetupValues>({
    resolver: zodResolver(matchSetupSchema),
    defaultValues: {
      gameId: routeGame,
      playMode: FUN_MODE_ONLY ? "fun" : storedMode,
      playerCount: GAMES[routeGame].maxPlayers === 4 ? 4 : 2,
      stakePc: 100,
    },
  });
  const values = watch();
  const summary = summarizeStake(values.stakePc, values.playerCount);
  const game = GAMES[values.gameId];

  useEffect(() => {
    setValue("gameId", routeGame);
    if (FUN_MODE_ONLY) setValue("playMode", "fun");
    if (GAMES[routeGame].maxPlayers < 4) {
      setValue("playerCount", 2);
    }
  }, [routeGame, setValue]);

  const onSubmit = handleSubmit((raw) => {
    const draft = FUN_MODE_ONLY ? { ...raw, playMode: "fun" as const } : raw;
    if (draft.playMode === "funds" && !ageConfirmed) {
      router.push("/age-verification");
      return;
    }
    if (draft.playMode === "funds" && excluded) {
      return;
    }
    saveMatchDraft(draft);
    if (draft.playMode === "funds" && disconnectNotice.isPending) {
      setHold("Checking your account…");
      return;
    }
    if (draft.playMode === "funds" && disconnectNotice.isError) {
      setHold("Could not check the disconnect warning. Try again.");
      return;
    }
    if (draft.playMode === "funds") {
      const locked = lockSentence(disconnectNotice.data?.lockedUntil ?? null);
      if (locked) {
        setHold(locked);
        return;
      }
      const nextWarning = disconnectNotice.data?.warning ?? null;
      if (nextWarning && seenWarning !== nextWarning) {
        setWarning(nextWarning);
        return;
      }
      router.push("/queue");
      return;
    }
    if (draft.gameId === "ludo") {
      router.push("/match/l-204");
      return;
    }
    if (draft.gameId === "chess" && draft.playMode === "fun") {
      router.push("/match/c-1");
      return;
    }
    if (draft.gameId === "whot" && draft.playMode === "fun") {
      router.push("/match/w-1");
      return;
    }
    if (draft.gameId === "draft" && draft.playMode === "fun") {
      router.push("/match/d-1");
      return;
    }
    router.push(`/match/preview-${draft.gameId}`);
  });

  const balance = wallet.data?.balancePc ?? 0;
  const short = !FUN_MODE_ONLY && values.playMode === "funds" && wallet.isSuccess && balance < values.stakePc;
  const confirmLabel =
    values.playMode === "fun"
      ? `Find a ${game.label} table`
      : `Confirm ${values.stakePc} PC & find ${game.label} match`;

  return (
    <Screen header={<AppHeader eyebrow="Match setup" title="Build your table" showBack gameId={values.gameId} />}>
        <ModeSwitch value={FUN_MODE_ONLY ? "fun" : values.playMode} onChange={(mode) => setValue("playMode", FUN_MODE_ONLY ? "fun" : mode)} />
        <View className="gap-2">
          <Text className="font-bold text-[13px] text-paper">Choose one game</Text>
          <View className="flex-row gap-1.5">
            {GAME_ORDER.map((gameId) => {
              const selected = values.gameId === gameId;
              return (
                <Pressable
                  key={gameId}
                  onPress={() => router.replace(`/match-setup/${gameId}`)}
                  className={`h-[59px] min-w-0 flex-1 items-center justify-center gap-1 rounded-[14px] ${selected ? "bg-violet" : "bg-card dark:bg-card-deep"}`}
                >
                  <Text className="font-display-extra text-[15px] text-paper" numberOfLines={1}>
                    {GAMES[gameId].label}
                  </Text>
                  <Text className={`font-body text-[9px] ${selected ? "text-paper" : "text-mist"}`} numberOfLines={1}>
                    {GAMES[gameId].maxPlayers === 4 ? "2 / 4 players" : "2 players"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text className="font-body text-[11px] text-mist">
            {values.playMode === "fun"
              ? `Only ${game.label} matches · No stake`
              : `Only ${game.label} matches · Same mode, stake & player count`}
          </Text>
        </View>
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="font-bold text-[13px] text-paper">Players at the table</Text>
            <Text className="font-semibold text-[11px] text-lime">Invite friends +</Text>
          </View>
          <View className="flex-row gap-2.5">
            <PlayerOption
              label="2 players"
              selected={values.playerCount === 2}
              onPress={() => setValue("playerCount", 2)}
            />
            <PlayerOption
              label="4 players"
              selected={values.playerCount === 4}
              disabled={game.maxPlayers < 4}
              onPress={() => setValue("playerCount", 4)}
            />
          </View>
          {formState.errors.playerCount ? (
            <Text className="font-body text-[11px] text-gold">{formState.errors.playerCount.message}</Text>
          ) : null}
        </View>
        {!FUN_MODE_ONLY && values.playMode === "funds" ? (
          <View className="gap-2">
            <View className="flex-row items-center justify-between">
              <Text className="font-bold text-[13px] text-paper">Your entry stake</Text>
              <Text className="font-body text-[11px] text-mist">
                Available: {formatPc(wallet.data?.balancePc ?? 0)}
              </Text>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {STAKE_OPTIONS.map((stake) => {
                const selected = values.stakePc === stake;
                return (
                  <Pressable
                    key={stake}
                    onPress={() => setValue("stakePc", stake)}
                    className={`h-[45px] basis-[31%] grow items-center justify-center rounded-[14px] ${selected ? "bg-lime" : "bg-card dark:bg-card-deep"}`}
                  >
                    <Text className={`font-extrabold text-[13px] ${selected ? "text-lime-ink" : "text-mist"}`} numberOfLines={1} adjustsFontSizeToFit>
                      {stake.toLocaleString("en-NG")} PC
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <Text className="font-body text-[13px] text-mist">No stake on this table.</Text>
        )}
        {!FUN_MODE_ONLY && values.playMode === "funds" ? (
          <View className="gap-2.5 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
            <View className="flex-row items-center justify-between">
              <Text className="font-display-extra text-[20px] text-paper">Know your stakes</Text>
              <View className="rounded-full bg-field px-2.5 py-1.5 dark:bg-field-deep">
                <Text className="font-bold text-[11px] text-lime">
                  {excluded ? "PAUSED" : ageConfirmed ? "AGE CONFIRMED" : "CHECK AGE"}
                </Text>
              </View>
            </View>
            <Detail label="Your cost" value={`${values.stakePc} PC · ${formatNairaFromPc(values.stakePc)}`} />
            <Detail label={`Table pool · ${values.playerCount} × ${values.stakePc} PC`} value={`${summary.pool} PC`} />
            <Detail label="Platform fee · 5% of pool" value={`${summary.fee} PC`} />
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="min-w-0 flex-1 font-body text-[13px] text-mist">Winner receives if everyone stays</Text>
              <Text className="font-extrabold text-[24px] text-lime">{summary.winnerReceives} PC</Text>
            </View>
            <Text className="font-body text-[10px] leading-[15px] text-mist">
              Net gain if you stay and win: {summary.netGain} PC ({formatNairaFromPc(summary.netGain)}). If you lose while staying: −{values.stakePc} PC. If you drop and your bot wins, you only collect half of each opponent who stayed, and nothing back from an opponent who also dropped. If your bot loses, the full stake is lost. No guaranteed return. The stake is held while we search, then moves into the pot when the table starts. If no opponent joins in 30 seconds, it comes back.
            </Text>
          </View>
        ) : null}
        {hold ? <Text className="font-body text-[13px] leading-5 text-gold">{hold}</Text> : null}
        <StakeWarningModal
          warning={warning}
          onClose={() => setWarning(null)}
          onContinue={() => {
            if (warning) acknowledgeWarning(warning);
            setWarning(null);
            router.push("/queue");
          }}
        />
        <PrimaryButton label={confirmLabel} onPress={onSubmit} disabled={short || (!FUN_MODE_ONLY && values.playMode === "funds" && excluded)} />
        {short ? (
          <Text className="text-center font-body text-[12px] text-gold">Your wallet does not have that stake.</Text>
        ) : null}
        {!FUN_MODE_ONLY && values.playMode === "funds" && excluded ? (
          <Text className="text-center font-body text-[12px] text-gold">
            Funds play is paused until your self-exclusion ends.
          </Text>
        ) : null}
        {!FUN_MODE_ONLY && values.playMode === "funds" ? <SafetyLink note="PC = Play coins · 1 PC = ₦10 · Funds play has risk." /> : null}
    </Screen>
  );
}

function PlayerOption({
  label,
  selected,
  disabled = false,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const Icon = label.startsWith("2") ? UsersRound : Users;
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      className={`h-[47px] flex-1 flex-row items-center justify-center gap-2 rounded-[14px] border ${
        selected ? "border-2 border-lime bg-field" : "border-track bg-card dark:bg-card-deep"
      } ${disabled ? "opacity-40" : ""}`}
    >
      <Icon color="#fcfaff" size={18} />
      <Text className="font-bold text-[13px] text-paper">{label}</Text>
    </Pressable>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-3">
      <Text className="min-w-0 flex-1 font-body text-[13px] text-mist">{label}</Text>
      <Text className="shrink-0 font-bold text-[14px] text-paper">{value}</Text>
    </View>
  );
}
