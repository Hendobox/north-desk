import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { ChessTable } from "@/components/chess-table";
import { PlayerMark } from "@/components/player-mark";
import { Screen } from "@/components/screen";
import { TableSocial } from "@/components/table-social";
import { useResponsive } from "@/lib/layout";
import type { TableChannel } from "@/services/table-channel";
import type { ChessState, Color } from "@/games/chess/engine";
import { seatLabel, type FundsPlay } from "@/games/queue/protocol";
import { summarizeStake } from "@/lib/games";
import { useAuth } from "@/providers/auth-provider";
import { connectChess, type ChessClient } from "@/services/chess-socket";
import { roomUrl } from "@/lib/room-url";

export function LiveChess({ youName, funds }: { youName: string; funds?: FundsPlay }) {
  const { userId } = useAuth();
  const playerId = useRef(userId ?? `guest-${Math.random().toString(36).slice(2, 8)}`).current;
  const roomId = useRef(funds?.roomId ?? `chess-${Math.random().toString(36).slice(2, 8)}`).current;
  const myColor = (funds?.seat ?? "white") as Color;
  const clientRef = useRef<ChessClient | null>(null);
  const [board, setBoard] = useState<ChessState | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [covered, setCovered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [channel, setChannel] = useState<TableChannel | null>(null);
  const { height, landscape } = useResponsive();

  useEffect(() => {
    const client = connectChess(roomUrl());
    clientRef.current = client;
    setChannel(client);
    const stop = client.on((message) => {
      setBoard(client.state);
      setEndsAt(client.turnEndsAt);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "settled") setNotice(message.notice);
      if (message.type === "sync" && message.state) setNotice("");
      if (message.type === "delta") {
        if (!message.auto) setCovered(false);
        else setCovered(true);
        if (message.events.some((event) => event.type === "won" || event.type === "draw")) setNotice("");
      }
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running. Start it with npm run ludo:server.");
    });
    client.join({ roomId, playerId, color: myColor, ...(funds ? {} : { fill: "bots" as const }) });
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      clientRef.current = null;
      setChannel(null);
      client.close();
    };
  }, [funds, myColor, playerId, roomId]);

  const yours = board?.turn === myColor && board.phase === "playing";
  const seconds = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
  const headline = !board
    ? "Opening the table…"
    : notice && (board.phase === "won" || board.phase === "draw")
      ? notice
      : board.phase === "won"
        ? board.winner === myColor
          ? `You won, ${youName}.`
          : funds
            ? `${seatLabel(board.winner ?? "", myColor, youName, funds.players)} takes the table.`
            : "Black takes the table."
        : board.phase === "draw"
          ? "The game is a draw."
        : covered && yours
          ? "The bot has your seat."
          : yours
            ? `${youName}, move.`
            : funds
              ? `${seatLabel(board.turn, myColor, youName, funds.players)} is playing.`
              : "Black is playing.";
  const detail = board?.phase === "draw"
    ? funds ? "Stakes return" : "No stake"
    : covered && yours
      ? "Tap a piece to play"
      : seconds === null
        ? funds ? `${funds.stakePc} PC in the pot` : "Play for fun"
        : `${String(seconds).padStart(2, "0")}s left`;
  const turn = board?.phase === "playing" ? board.turn : null;

  return (
    <Screen scroll={landscape || height < 820} header={<AppHeader eyebrow={funds ? "Funds table" : "Fun table"} title="Chess" showBack gameId="chess" />}>
      <View className="flex-row items-center justify-between">
        <Text className="font-body text-[11px] text-mist">2 players · {funds ? "Play for funds" : "Play for fun"}</Text>
        <Text className="font-bold text-[12px] text-lime">{funds ? `${summarizeStake(funds.stakePc, 2).winnerReceives} PC` : "No stake"}</Text>
      </View>
      <View className="flex-row gap-3">
        {(funds?.players ?? [
          { seat: "white", name: youName === "You" ? "You" : `${youName} · You`, playerId: "you" },
          { seat: "black", name: "Bot", playerId: "bot" },
        ]).map((player) => (
          <SeatChip
            key={player.seat}
            name={seatLabel(player.seat, myColor, youName, funds?.players ?? [{ seat: "white", name: youName, playerId: "you" }, { seat: "black", name: "Bot", playerId: "bot" }])}
            mark={player.seat === myColor ? youName : player.name}
            detail={player.seat === "white" ? "White" : "Black"}
            active={turn === player.seat}
          />
        ))}
      </View>
      {funds && covered ? <Text className="font-body text-[12px] text-gold">A bot is covering a disconnected seat.</Text> : null}
      <ChessTable state={board} you={myColor} onMove={(action) => clientRef.current?.move(action)} />
      <View className="min-h-[62px] justify-center rounded-2xl bg-lime px-4 py-3">
        <Text className="font-display text-[22px] text-lime-ink" numberOfLines={2}>
          {headline}
        </Text>
        <Text className="font-body text-[11px] text-lime-ink">{detail}</Text>
      </View>
      <TableSocial channel={channel} youId={userId} youName={youName} fallback={funds?.players ?? []} />
      {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
      {board && board.phase !== "playing" ? (
        <Pressable accessibilityRole="button" onPress={() => router.replace(userId ? "/lobby" : "/")}>
          <Text className="text-center font-semibold text-[12px] text-lime">Back to the lobby</Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}

function SeatChip({ name, mark, detail, active }: { name: string; mark: string; detail: string; active: boolean }) {
  return (
    <View className={`min-w-0 flex-1 flex-row items-center gap-2 rounded-[14px] ${active ? "bg-field p-1.5 dark:bg-field-deep" : ""}`}>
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
