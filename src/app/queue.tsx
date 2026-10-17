import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { StakeWarningModal, lockSentence } from "@/components/stake-warning";
import type { QueueServerMessage } from "@/games/queue/protocol";
import { GAMES } from "@/lib/games";
import { queryClient } from "@/lib/query-client";
import { useAuth } from "@/providers/auth-provider";
import { connectQueue, type QueueClient } from "@/services/queue-socket";
import { useDisconnectNotice, useProfile } from "@/hooks/use-catalog";
import { useSessionStore } from "@/stores/session-store";

import { roomUrl } from "@/lib/room-url";

export default function QueueScreen() {
  const draft = useSessionStore((state) => state.matchDraft);
  const saveFundsMatch = useSessionStore((state) => state.saveFundsMatch);
  const { session, userId } = useAuth();
  const profile = useProfile();
  const disconnectNotice = useDisconnectNotice();
  const seenWarning = useSessionStore((state) => state.seenDisconnectWarning);
  const acknowledgeWarning = useSessionStore((state) => state.acknowledgeDisconnectWarning);
  const clientRef = useRef<QueueClient | null>(null);
  const matched = useRef(false);
  const [message, setMessage] = useState<QueueServerMessage | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const game = GAMES[draft.gameId];
  const warning = disconnectNotice.data?.warning ?? null;
  const locked = lockSentence(disconnectNotice.data?.lockedUntil ?? null);
  const needsWarning = Boolean(warning && seenWarning !== warning);
  const canSearch = !disconnectNotice.isLoading && !locked && !needsWarning;

  useEffect(() => {
    if (!userId || !session?.access_token || draft.playMode !== "funds" || profile.isLoading || !canSearch) return;
    const client = connectQueue(roomUrl());
    clientRef.current = client;
    const stop = client.on((next) => {
      setMessage(next);
      if (next.type === "queued" || next.type === "refunded" || next.type === "rejected") {
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
      if (next.type === "matched") {
        matched.current = true;
        saveFundsMatch(next);
        router.replace(`/match/${next.roomId}`);
      }
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") {
        setMessage({ type: "rejected", message: "The game room is not running. Start it with npm run ludo:server." });
      }
    });
    client.join({
      gameId: draft.gameId,
      playerCount: draft.playerCount === 4 ? 4 : 2,
      stakePc: draft.stakePc,
      accessToken: session.access_token,
      displayName: profile.data?.displayName ?? "Player",
    });
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      if (!matched.current) client.cancel();
      client.close();
      clientRef.current = null;
    };
  }, [canSearch, draft.gameId, draft.playMode, draft.playerCount, draft.stakePc, profile.data?.displayName, profile.isLoading, saveFundsMatch, session?.access_token, userId]);

  useEffect(() => {
    if (!userId) router.replace("/sign-in?intent=funds");
    else if (draft.playMode !== "funds") router.replace("/lobby");
  }, [draft.playMode, userId]);

  const endsAt = message?.type === "queued" ? message.endsAt : null;
  const seconds = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
  const headline = locked
    ? locked
    : message?.type === "refunded"
      ? message.message
      : message?.type === "rejected"
        ? message.message
        : message?.type === "queued"
          ? `Looking for ${draft.playerCount - 1} more ${draft.playerCount - 1 === 1 ? "player" : "players"}`
          : needsWarning
            ? "Read this before your stake is held."
            : "Holding your stake…";
  const detail =
    message?.type === "queued"
      ? `${draft.stakePc} PC is held · ${seconds ?? 0}s left`
      : "Your stake is held while we search. It is not in the pot yet.";

  return (
    <Screen header={<AppHeader eyebrow="Funds search" title={game.label} showBack gameId={draft.gameId} />}>
      <View className="gap-2 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
        <Text className="font-display text-[28px] text-paper" numberOfLines={4}>{headline}</Text>
        <Text className="font-body text-[13px] leading-5 text-mist">{detail}</Text>
        <Text className="font-body text-[12px] leading-5 text-mist">
          {draft.playerCount} seats · {draft.stakePc} PC each. A bot does not start a money table. If no one joins, the hold comes back. A bot only covers a seat after the match has started and someone drops.
        </Text>
      </View>
      <StakeWarningModal
        warning={needsWarning ? warning : null}
        onClose={() => router.replace("/lobby")}
        onContinue={() => {
          if (warning) acknowledgeWarning(warning);
        }}
      />
      {locked || message?.type === "refunded" || message?.type === "rejected" ? (
        <PrimaryButton label="Back to the lobby" onPress={() => router.replace("/lobby")} />
      ) : (
        <PrimaryButton label="Leave the search" onPress={() => clientRef.current?.cancel()} />
      )}
    </Screen>
  );
}
