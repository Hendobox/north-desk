import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { FUN_MODE_ONLY } from "@/config/features";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { SpectatorBoard } from "@/components/spectator-board";
import { STAKE_CHOICES } from "@/games/queue/protocol";
import { formatPc } from "@/lib/games";
import { fetchLiveTable, placeSpectatorBet, type LiveTable } from "@/services/spectate";

export default function SpectateBetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const matchId = Array.isArray(id) ? id[0] : id;
  const [table, setTable] = useState<LiveTable | null>(null);
  const [backed, setBacked] = useState<string | null>(null);
  const [stake, setStake] = useState<number>(STAKE_CHOICES[0]);
  const [notice, setNotice] = useState("Loading the table…");
  const [busy, setBusy] = useState(false);
  const [boardLive, setBoardLive] = useState(false);

  useEffect(() => {
    if (!matchId) return;
    let gone = false;
    void fetchLiveTable(matchId)
      .then((row) => {
        if (gone) return;
        setTable(row);
        setBacked(row?.seats[0]?.userId ?? null);
        setNotice(row ? "" : "That table is not live.");
      })
      .catch(() => {
        if (!gone) setNotice("That table could not be loaded.");
      });
    return () => {
      gone = true;
    };
  }, [matchId]);

  const place = async () => {
    if (!matchId || !backed) return;
    setBusy(true);
    try {
      await placeSpectatorBet(matchId, backed, stake);
      setNotice(`Stake held: ${formatPc(stake)}. Winners split the pool after a 5% fee.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That wager could not be placed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={<AppHeader eyebrow={table ? label(table.gameId) : "Front row"} title="Watch the table" showBack />}>
      {matchId && table ? (
        <SpectatorBoard gameId={table.gameId} roomId={matchId} seats={table.seats} onLive={setBoardLive} />
      ) : null}
      {!FUN_MODE_ONLY && table && boardLive && table.mode === "funds" ? (
        <View className="gap-3 rounded-3xl bg-card p-4 dark:bg-card-deep">
          <Text className="font-body text-[12px] text-mist">Table stake {formatPc(table.stakePc)} · Back a player you can see</Text>
          <View className="flex-row flex-wrap gap-2">
            {table.seats.map((seat) => {
              const active = seat.userId === backed;
              return (
                <Pressable
                  key={seat.userId}
                  accessibilityRole="button"
                  accessibilityLabel={`Back ${seat.name}`}
                  onPress={() => setBacked(seat.userId)}
                  className={`min-w-[46%] flex-1 gap-1 rounded-2xl p-3 ${active ? "border-2 border-lime bg-violet" : "bg-field dark:bg-field-deep"}`}
                >
                  <Text className="font-bold text-[14px] text-paper" numberOfLines={1}>
                    {seat.name}
                  </Text>
                  <Text className="font-body text-[11px] text-mist" numberOfLines={1}>
                    {seat.color ?? `Seat ${seat.seat + 1}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {STAKE_CHOICES.map((amount) => {
              const active = amount === stake;
              return (
                <Pressable
                  key={amount}
                  accessibilityRole="button"
                  onPress={() => setStake(amount)}
                  className={`rounded-xl px-3 py-2 ${active ? "bg-lime" : "bg-field dark:bg-field-deep"}`}
                >
                  <Text className={`font-bold text-[12px] ${active ? "text-lime-ink" : "text-paper"}`}>{formatPc(amount)}</Text>
                </Pressable>
              );
            })}
          </View>
          <PrimaryButton label={busy ? "Holding stake" : `Hold ${formatPc(stake)}`} onPress={place} disabled={busy || !backed} />
          <Text className="font-body text-[11px] text-mist">
            You cannot bet on a match you are seated in. A draw or an abandoned table returns the stake.
          </Text>
        </View>
      ) : null}
      {notice ? <Text className="font-body text-[13px] text-gold">{notice}</Text> : null}
    </Screen>
  );
}

function label(gameId: string): string {
  return gameId.charAt(0).toUpperCase() + gameId.slice(1);
}
