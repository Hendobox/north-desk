import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PlayerMark } from "@/components/player-mark";
import { Screen } from "@/components/screen";
import { TableSocial } from "@/components/table-social";
import type { TableChannel } from "@/services/table-channel";
import { WhotTable } from "@/components/whot-table";
import { seatLabel, type FundsPlay } from "@/games/queue/protocol";
import { seatsForCount, shapeLabel, type Seat, type WhotView } from "@/games/whot/engine";
import { summarizeStake } from "@/lib/games";
import { useAuth } from "@/providers/auth-provider";
import { connectWhot, type WhotClient } from "@/services/whot-socket";

import { roomUrl } from "@/lib/room-url";

export function LiveWhot({ youName, playerCount, funds }: { youName: string; playerCount: number; funds?: FundsPlay }) {
  const { userId } = useAuth();
  const playerId = useRef(userId ?? `guest-${Math.random().toString(36).slice(2, 8)}`).current;
  const roomId = useRef(funds?.roomId ?? `whot-${Math.random().toString(36).slice(2, 8)}`).current;
  const mySeat = (funds?.seat ?? "pink") as Seat;
  const seats = useRef((funds?.seats ?? seatsForCount(playerCount)) as Seat[]).current;
  const clientRef = useRef<WhotClient | null>(null);
  const [view, setView] = useState<WhotView | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [covered, setCovered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [channel, setChannel] = useState<TableChannel | null>(null);

  useEffect(() => {
    const client = connectWhot(roomUrl());
    clientRef.current = client;
    setChannel(client);
    const stop = client.on((message) => {
      setView(client.view);
      setEndsAt(client.turnEndsAt);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "settled") setNotice(message.notice);
      if (message.type === "sync" && message.view) setNotice("");
      if (message.type === "delta") {
        if (!message.auto) setCovered(false);
        else setCovered(true);
        if (message.view.phase === "won") setNotice("");
      }
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running. Start it with npm run ludo:server.");
    });
    client.join({ roomId, playerId, seat: mySeat, seats, ...(funds ? {} : { fill: "bots" as const }) });
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      clientRef.current = null;
      setChannel(null);
      client.close();
    };
  }, [funds, mySeat, playerId, roomId, seats]);

  const yours = view?.phase === "playing" && view.turn === mySeat;
  const seconds = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
  const headline = !view
    ? "Opening the table…"
    : notice && view.phase === "won"
      ? notice
      : view.phase === "won"
        ? view.winner === mySeat
          ? "You won"
          : funds
            ? `${seatLabel(view.winner ?? "", mySeat, youName, funds.players)} takes the table.`
            : `${seatName(view.winner)} takes the table.`
      : covered && yours
        ? "The bot has your seat."
        : yours && view.pending
          ? `Play a ${view.pending.defend} or pick ${view.pending.amount}.`
          : yours && view.call
            ? `Play ${shapeLabel(view.call)}.`
            : yours
              ? `${youName}, play.`
              : funds
                ? `${seatLabel(view.turn ?? "", mySeat, youName, funds.players)} is playing.`
                : `${seatName(view.turn)} is playing.`;
  const detail = covered && yours ? "Tap a card to play." : seconds === null ? (funds ? `${funds.stakePc} PC in the pot` : "Play for fun") : `${String(seconds).padStart(2, "0")}s left`;
  const shown = view?.seats ?? seats;

  return (
    <Screen header={<AppHeader eyebrow={funds ? "Funds table" : "Fun table"} title="Whot" showBack gameId="whot" />}>
      <View className="flex-row items-center justify-between">
        <Text className="font-body text-[11px] text-mist">{shown.length} players · {funds ? "Play for funds" : "Play for fun"}</Text>
        <Text className="font-bold text-[12px] text-lime">{funds ? `${summarizeStake(funds.stakePc, funds.playerCount).winnerReceives} PC` : "No stake"}</Text>
      </View>
      {funds && covered ? <Text className="font-body text-[12px] text-gold">A bot is covering a disconnected seat.</Text> : null}
      <View className="flex-row flex-wrap gap-2">
        {shown.map((seat) => (
          <SeatChip
            key={seat}
            name={seatLabel(seat, mySeat, youName, funds?.players)}
            mark={seat === mySeat ? youName : seatLabel(seat, mySeat, youName, funds?.players)}
            detail={seatName(seat)}
            active={view?.phase === "playing" && view.turn === seat}
          />
        ))}
      </View>
      <WhotTable
        view={view}
        onPlay={(action) => clientRef.current?.play(action)}
        onMarket={() => clientRef.current?.market()}
      />
      <View className="min-h-[62px] justify-center rounded-2xl bg-lime px-4 py-3">
        <Text className="font-display text-[22px] text-lime-ink" numberOfLines={2}>
          {headline}
        </Text>
        <Text className="font-body text-[11px] text-lime-ink">{detail}</Text>
      </View>
      <TableSocial channel={channel} youId={userId} youName={youName} fallback={funds?.players ?? []} />
      {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
      {view && view.phase !== "playing" ? (
        <Pressable accessibilityRole="button" onPress={() => router.replace(userId ? "/lobby" : "/")}>
          <Text className="text-center font-semibold text-[12px] text-lime">Back to the lobby</Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}

function seatName(seat: Seat | null): string {
  if (!seat) return "The table";
  return seat.charAt(0).toUpperCase() + seat.slice(1);
}

function SeatChip({ name, mark, detail, active }: { name: string; mark: string; detail: string; active: boolean }) {
  return (
    <View className={`min-w-[46%] flex-1 flex-row items-center gap-2 rounded-[14px] ${active ? "bg-field p-1.5 dark:bg-field-deep" : ""}`}>
      <PlayerMark name={mark} size={38} />
      <View className="min-w-0 flex-1">
        <Text className="font-bold text-[12px] text-paper" numberOfLines={1}>
          {name}
        </Text>
        <Text className={`font-body text-[10px] ${active ? "text-lime" : "text-mist"}`} numberOfLines={1}>
          {active ? "This turn" : detail}
        </Text>
      </View>
    </View>
  );
}
