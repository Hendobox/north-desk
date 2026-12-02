import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { DieFace } from "@/components/die-face";
import { LudoTable } from "@/components/ludo-table";
import { PlayerMark } from "@/components/player-mark";
import { Screen } from "@/components/screen";
import { TableSocial } from "@/components/table-social";
import { useResponsive } from "@/lib/layout";
import type { TableChannel } from "@/services/table-channel";
import { seatLabel, type FundsPlay } from "@/games/queue/protocol";
import { seatsForCount } from "@/games/ludo/board-map";
import { currentSeat, type Dice, type LudoState, type Seat } from "@/games/ludo/engine";
import { summarizeStake } from "@/lib/games";
import { useAuth } from "@/providers/auth-provider";
import { connectLudo, type LudoClient } from "@/services/socket";

import { roomUrl } from "@/lib/room-url";

function seatName(seat: Seat) {
  return seat.charAt(0).toUpperCase() + seat.slice(1);
}

const tones = {
  pink: "text-pink",
  cyan: "text-cyan",
  gold: "text-gold",
  lime: "text-lime",
} as const;

export function LiveLudo({ youName, playerCount, funds }: { youName: string; playerCount: number; funds?: FundsPlay }) {
  const { userId } = useAuth();
  const playerId = useRef(userId ?? `guest-${Math.random().toString(36).slice(2, 8)}`).current;
  const roomId = useRef(funds?.roomId ?? `fun-${Math.random().toString(36).slice(2, 8)}`).current;
  const mySeat = (funds?.seat ?? "pink") as Seat;
  const seats = useRef((funds?.seats ?? seatsForCount(playerCount)) as Seat[]).current;
  const clientRef = useRef<LudoClient | null>(null);
  const [board, setBoard] = useState<LudoState | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [reveal, setReveal] = useState<{ seat: Seat; dice: Dice; until: number } | null>(null);
  const [spin, setSpin] = useState<Dice | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [covering, setCovering] = useState(false);
  const [tick, setTick] = useState(0);
  const [channel, setChannel] = useState<TableChannel | null>(null);
  const { height, landscape } = useResponsive();

  useEffect(() => {
    const client = connectLudo(roomUrl());
    clientRef.current = client;
    setChannel(client);
    const stop = client.on((message) => {
      setBoard(client.state);
      setEndsAt(client.turnEndsAt);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "settled") setNotice(message.notice);
      if (message.type === "sync" && message.state) setNotice("");
      if (message.type === "delta") {
        setCovering(message.auto);
        const rolled = message.events.find((event) => event.type === "rolled");
        if (rolled && rolled.type === "rolled") {
          setReveal({ seat: rolled.seat, dice: rolled.dice, until: Date.now() + 2_800 });
        }
        if (message.events.some((event) => event.type === "won")) setNotice("");
      }
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The Ludo room is not running. Start it with npm run ludo:server.");
    });
    client.join({
      roomId,
      playerId,
      seat: mySeat,
      seats,
      ...(funds ? {} : { fill: "bots" as const }),
    });
    const clock = setInterval(() => setTick((value) => value + 1), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      clientRef.current = null;
      setChannel(null);
      client.close();
    };
  }, [funds, mySeat, playerCount, playerId, roomId, seats]);

  useEffect(() => {
    if (!reveal) return;
    setSpin(1);
    const started = Date.now();
    const spinning = setInterval(() => {
      setSpin((value) => (((value ?? 1) % 6) + 1) as Dice);
      if (Date.now() - started >= 700) {
        clearInterval(spinning);
        setSpin(null);
      }
    }, 110);
    return () => clearInterval(spinning);
  }, [reveal]);

  const seat = board ? currentSeat(board) : null;
  const yours = seat === mySeat;
  const seconds = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - Date.now() - tick + tick) / 1000));
  const winner = board?.winner;
  const showing = reveal !== null && Date.now() < reveal.until;
  const rolledBy = reveal ? who(reveal.seat) : "";
  const headline = !board
    ? "Opening the table…"
    : board.phase === "won" && notice
      ? notice
      : board.phase === "won"
        ? winner === mySeat
          ? `You won, ${youName}.`
          : funds
            ? `${seatLabel(winner ?? "", mySeat, youName, funds.players)} takes the table.`
            : "The bot takes the table."
      : showing && spin
        ? `${rolledBy} is rolling.`
        : showing && board.phase === "awaiting-move" && yours
          ? `${youName}, you rolled a ${reveal?.dice}. Tap a token.`
          : showing
            ? `${rolledBy} rolled a ${reveal?.dice}.`
            : yours && board.phase === "awaiting-roll"
              ? `${youName}, your turn to roll.`
              : board.phase === "awaiting-roll"
                ? `${who(seat)}, turn to roll.`
                : yours
                  ? "Tap one of your tokens."
                  : `${who(seat)} is moving.`;
  const detail = seconds === null ? (funds ? `${funds.stakePc} PC in the pot` : "Play for fun") : `${String(seconds).padStart(2, "0")}s left`;
  const pot = funds ? `${summarizeStake(funds.stakePc, funds.playerCount).winnerReceives} PC` : "No stake";
  const die = spin ?? (showing || board?.phase === "awaiting-move" ? reveal?.dice ?? board?.dice ?? null : null);

  function who(color: Seat | null) {
    if (!color) return "A player";
    if (color === mySeat) return youName;
    return funds?.players?.find((player) => player.seat === color)?.name ?? seatName(color);
  }

  return (
    <Screen scroll={landscape || height < 820} header={<AppHeader eyebrow={funds ? "Funds table" : "Fun table"} title="Ludo" showBack gameId="ludo" />}>
      <View className="flex-row items-center justify-between">
        <Text className="font-body text-[11px] text-mist">{playerCount} players · {funds ? "Play for funds" : "Play for fun"}</Text>
        <Text className="font-bold text-[12px] text-lime">{pot}</Text>
      </View>
      <View className="flex-row flex-wrap gap-3">
        {(board?.players ?? seatsForCount(playerCount).map((item) => ({ seat: item }))).map((player) => (
          <View
            key={player.seat}
            className={`min-w-0 flex-1 flex-row items-center gap-2 rounded-[14px] ${playerCount > 2 ? "basis-[47%]" : ""} ${player.seat === seat ? "bg-field p-1.5 dark:bg-field-deep" : ""}`}
          >
            <PlayerMark name={player.seat === mySeat ? youName : seatLabel(player.seat, mySeat, youName, funds?.players)} size={38} />
            <View className="min-w-0 flex-1">
              <Text className="font-bold text-[12px] text-paper" numberOfLines={1}>
                {seatLabel(player.seat, mySeat, youName, funds?.players)}
              </Text>
              <Text className={`font-body text-[10px] ${tones[player.seat]}`} numberOfLines={1}>
                {player.seat === seat ? "This turn" : seatName(player.seat)}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <View className="min-h-[92px] flex-row items-center gap-3 rounded-2xl bg-lime px-4 py-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={yours && board?.phase === "awaiting-roll" ? "Roll the dice" : "Dice"}
          disabled={!yours || board?.phase !== "awaiting-roll"}
          onPress={() => clientRef.current?.roll()}
        >
          <DieFace value={die} size={76} />
        </Pressable>
        <View className="min-w-0 flex-1">
          <Text className="font-display text-[22px] text-lime-ink" numberOfLines={4}>
            {headline}
          </Text>
          <Text className="font-body text-[11px] text-lime-ink">{detail}</Text>
        </View>
      </View>
      <LudoTable state={board} you={mySeat} onMove={(token) => clientRef.current?.move(token)} />
      {funds && covering ? <Text className="font-body text-[12px] text-gold">A bot is covering a disconnected seat.</Text> : null}
      <TableSocial channel={channel} youId={userId} youName={youName} fallback={funds?.players ?? []} />
      {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
      {board?.phase === "won" ? (
        <Pressable accessibilityRole="button" onPress={() => router.replace(userId ? "/lobby" : "/")}>
          <Text className="text-center font-semibold text-[12px] text-lime">Back to the lobby</Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}
