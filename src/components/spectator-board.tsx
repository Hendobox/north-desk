import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { ChessTable } from "@/components/chess-table";
import { DraftTable } from "@/components/draft-table";
import { DieFace } from "@/components/die-face";
import { LudoTable } from "@/components/ludo-table";
import { PlayerMark } from "@/components/player-mark";
import { WhotTable } from "@/components/whot-table";
import type { ChessState } from "@/games/chess/engine";
import type { DraftState } from "@/games/draft/engine";
import { currentSeat, type LudoState } from "@/games/ludo/engine";
import type { WhotView } from "@/games/whot/engine";
import type { LiveSeat } from "@/services/spectate";
import { connectChess } from "@/services/chess-socket";
import { connectDraft } from "@/services/draft-socket";
import { connectLudo } from "@/services/socket";
import { connectWhot } from "@/services/whot-socket";
import { roomUrl } from "@/lib/room-url";

export function SpectatorBoard({
  gameId,
  roomId,
  seats,
  onLive,
}: {
  gameId: string;
  roomId: string;
  seats: readonly LiveSeat[];
  onLive: (live: boolean) => void;
}) {
  if (gameId === "ludo") return <LudoWatch roomId={roomId} seats={seats} onLive={onLive} />;
  if (gameId === "whot") return <WhotWatch roomId={roomId} seats={seats} onLive={onLive} />;
  if (gameId === "draft") return <DraftWatch roomId={roomId} seats={seats} onLive={onLive} />;
  return <ChessWatch roomId={roomId} seats={seats} onLive={onLive} />;
}

function ChessWatch({ roomId, seats, onLive }: WatchProps) {
  const [board, setBoard] = useState<ChessState | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [now, setNow] = useState(() => Date.now());

  const report = useLiveReport(onLive);
  useEffect(() => {
    const client = connectChess(roomUrl());
    const stop = client.on((message) => {
      setBoard(client.state);
      setEndsAt(client.turnEndsAt);
      report(client.state !== null);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "sync" && message.state) setNotice("");
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running.");
    });
    client.watch(roomId);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      report(false);
      client.close();
    };
  }, [report, roomId]);

  const turn = board?.phase === "playing" ? board.turn : null;
  return (
    <WatchChrome
      seats={seats}
      active={turn}
      notice={notice}
      endsAt={endsAt}
      now={now}
      headline={headline(board?.phase ?? null, turn, seats)}
    >
      <ChessTable state={board} you="white" readonly />
    </WatchChrome>
  );
}

function LudoWatch({ roomId, seats, onLive }: WatchProps) {
  const [board, setBoard] = useState<LudoState | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [now, setNow] = useState(() => Date.now());

  const report = useLiveReport(onLive);
  useEffect(() => {
    const client = connectLudo(roomUrl());
    const stop = client.on((message) => {
      setBoard(client.state);
      setEndsAt(client.turnEndsAt);
      report(client.state !== null);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "sync" && message.state) setNotice("");
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running.");
    });
    client.watch(roomId);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      report(false);
      client.close();
    };
  }, [report, roomId]);

  const turn = board && board.phase !== "won" ? currentSeat(board) : null;
  const rolling = board?.phase === "awaiting-roll";
  const line = !board
    ? "Waiting for the board."
    : board.phase === "won"
      ? `${nameFor(board.winner, seats)} takes the table.`
      : rolling
        ? `${nameFor(turn, seats)}, turn to roll.`
        : board.dice
          ? `${nameFor(turn, seats)} rolled a ${board.dice}.`
          : `${nameFor(turn, seats)} is moving.`;
  return (
    <WatchChrome
      seats={seats}
      active={turn}
      notice={notice}
      endsAt={endsAt}
      now={now}
      headline={line}
      die={board?.phase === "awaiting-move" ? board.dice : null}
    >
      <LudoTable state={board} you="pink" readonly />
    </WatchChrome>
  );
}

function DraftWatch({ roomId, seats, onLive }: WatchProps) {
  const [board, setBoard] = useState<DraftState | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [now, setNow] = useState(() => Date.now());

  const report = useLiveReport(onLive);
  useEffect(() => {
    const client = connectDraft(roomUrl());
    const stop = client.on((message) => {
      setBoard(client.state);
      setEndsAt(client.turnEndsAt);
      report(client.state !== null);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "sync" && message.state) setNotice("");
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running.");
    });
    client.watch(roomId);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      report(false);
      client.close();
    };
  }, [report, roomId]);

  const turn = board?.phase === "playing" ? board.turn : null;
  return (
    <WatchChrome seats={seats} active={turn} notice={notice} endsAt={endsAt} now={now} headline={headline(board?.phase ?? null, turn, seats)}>
      <DraftTable state={board} you="white" readonly />
    </WatchChrome>
  );
}

function WhotWatch({ roomId, seats, onLive }: WatchProps) {
  const [board, setBoard] = useState<WhotView | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [notice, setNotice] = useState("Opening the table…");
  const [now, setNow] = useState(() => Date.now());

  const report = useLiveReport(onLive);
  useEffect(() => {
    const client = connectWhot(roomUrl());
    const stop = client.on((message) => {
      setBoard(client.view);
      setEndsAt(client.turnEndsAt);
      report(client.view !== null);
      if (message.type === "rejected") setNotice(message.message);
      if (message.type === "sync" && message.view) setNotice("");
    });
    const stopStatus = client.onStatus((status) => {
      if (status === "offline") setNotice("The game room is not running.");
    });
    client.watch(roomId);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(clock);
      stop();
      stopStatus();
      report(false);
      client.close();
    };
  }, [report, roomId]);

  const turn = board?.phase === "playing" ? board.turn : null;
  return (
    <WatchChrome seats={seats} active={turn} notice={notice} endsAt={endsAt} now={now} headline={headline(board?.phase ?? null, turn, seats)}>
      {board ? (
        <Text className="font-body text-[12px] text-mist">
          {board.seats.map((seat) => `${nameFor(seat, seats)} · ${board.counts[seat]} cards`).join("  ·  ")}
        </Text>
      ) : null}
      <WhotTable view={board} readonly />
    </WatchChrome>
  );
}

function WatchChrome({
  seats,
  active,
  notice,
  endsAt,
  now,
  headline,
  die = null,
  children,
}: {
  seats: readonly LiveSeat[];
  active: string | null;
  notice: string;
  endsAt: number | null;
  now: number;
  headline: string;
  die?: 1 | 2 | 3 | 4 | 5 | 6 | null;
  children: ReactNode;
}) {
  const seconds = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
  const clock = seconds === null ? null : `${String(seconds).padStart(2, "0")}s`;
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        {(seats.length > 0 ? seats : []).map((seat) => (
          <View key={seat.userId} className={`min-w-[46%] flex-1 flex-row items-center gap-2 rounded-2xl p-2 ${active === seat.color ? "bg-lime" : "bg-card dark:bg-card-deep"}`}>
            <PlayerMark name={seat.name} size={36} />
            <View className="flex-1">
              <Text className={`font-bold text-[13px] ${active === seat.color ? "text-lime-ink" : "text-paper"}`} numberOfLines={1}>
                {seat.name}
              </Text>
              <Text className={`font-body text-[11px] ${active === seat.color ? "text-lime-ink" : "text-mist"}`} numberOfLines={1}>
                {seat.color ?? `Seat ${seat.seat + 1}`}
              </Text>
            </View>
          </View>
        ))}
      </View>
      {children}
      <View className="min-h-[62px] flex-row items-center gap-3 rounded-2xl bg-lime px-4 py-3">
        {die ? <DieFace value={die} size={56} /> : null}
        <View className="min-w-0 flex-1">
          <Text className="font-display text-[22px] text-lime-ink" numberOfLines={2}>
            {clock ?? (notice || headline)}
          </Text>
          <Text className="font-body text-[12px] text-lime-ink">{clock ? notice || headline : ""}</Text>
        </View>
      </View>
    </View>
  );
}

function headline(phase: string | null, turn: string | null, seats: readonly LiveSeat[]): string {
  if (phase === "won" || phase === "draw") return phase === "draw" ? "The game is a draw." : `${nameFor(turn, seats)} takes the table.`;
  if (!turn) return "Waiting for the board.";
  return `${nameFor(turn, seats)} is playing.`;
}

function nameFor(seat: string | null, seats: readonly LiveSeat[]): string {
  if (!seat) return "A player";
  return seats.find((item) => item.color === seat)?.name ?? seat;
}

function useLiveReport(onLive: (live: boolean) => void) {
  const ref = useRef(onLive);
  ref.current = onLive;
  return useRef((live: boolean) => ref.current(live)).current;
}

interface WatchProps {
  roomId: string;
  seats: readonly LiveSeat[];
  onLive: (live: boolean) => void;
}
