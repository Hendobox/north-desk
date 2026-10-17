import { Pressable, View } from "react-native";

import { CENTER, HOME, SEAT_COLOR, TRACK, YARD as YARD_SLOTS, yardOf } from "@/games/ludo/board-map";
import { currentSeat, isSafeSquare, legalMoves, locate, type LudoState, type Seat } from "@/games/ludo/engine";
import { useAppLayout } from "@/lib/layout";

const TRACK_AT = new Map(TRACK.map((cell, index) => [`${cell[0]},${cell[1]}`, index]));
const HOME_AT = new Map<string, Seat>();
for (const [seat, cells] of Object.entries(HOME) as [Seat, readonly (readonly [number, number])[]][]) {
  for (const [row, col] of cells) HOME_AT.set(`${row},${col}`, seat);
}

interface Piece {
  key: string;
  seat: Seat;
  token: number;
  row: number;
  col: number;
  legal: boolean;
}

function pieces(state: LudoState, you: Seat, readonly = false): Piece[] {
  const yours = !readonly && currentSeat(state) === you && state.phase === "awaiting-move";
  const legal = new Set(yours ? legalMoves(state).map((move) => move.token) : []);
  const drawn: Piece[] = [];
  for (const player of state.players) {
    player.tokens.forEach((token, index) => {
      const place = locate(player.seat, token.progress);
      const square = squareFor(player.seat, index, place.where, place.index);
      if (!square) return;
      drawn.push({
        key: `${player.seat}-${index}`,
        seat: player.seat,
        token: index,
        row: square[0],
        col: square[1],
        legal: player.seat === you && legal.has(index),
      });
    });
  }
  return drawn;
}

function squareFor(seat: Seat, index: number, where: string, at: number | null): readonly [number, number] | null {
  if (where === "yard") return YARD_SLOTS[seat][index] ?? null;
  if (where === "track" && at !== null) return TRACK[at] ?? null;
  if (where === "home" && at !== null) return HOME[seat][at] ?? null;
  return CENTER;
}

function paint(row: number, col: number): string {
  const key = `${row},${col}`;
  const home = HOME_AT.get(key);
  if (home) return SEAT_COLOR[home];
  const track = TRACK_AT.get(key);
  if (track !== undefined) return isSafeSquare(track) ? "#fff4c2" : "#f6f0ff";
  if (row >= 6 && row <= 8 && col >= 6 && col <= 8) return "#efe6ff";
  const yard = yardOf(row, col);
  if (yard) return SEAT_COLOR[yard];
  return "#f6f0ff";
}

export function LudoTable({
  state,
  you,
  onMove,
  readonly = false,
}: {
  state: LudoState | null;
  you: Seat;
  onMove?: (token: number) => void;
  readonly?: boolean;
}) {
  const { boardSize } = useAppLayout();
  const cell = boardSize / 15;
  const drawn = state ? pieces(state, you, readonly) : [];

  return (
    <View style={{ width: boardSize, height: boardSize }} className="self-center overflow-hidden rounded-[18px]">
      {Array.from({ length: 15 }, (_, row) => (
        <View key={row} style={{ height: cell, flexDirection: "row" }}>
          {Array.from({ length: 15 }, (_, col) => (
            <View
              key={col}
              style={{ width: cell, height: cell, backgroundColor: paint(row, col), borderWidth: 0.5, borderColor: "#ddd4ea" }}
            />
          ))}
        </View>
      ))}
      {drawn.map((piece) => {
        const body = (
          <View
            style={{
              width: cell * 0.7,
              height: cell * 0.7,
              borderRadius: cell,
              backgroundColor: SEAT_COLOR[piece.seat],
              borderWidth: piece.legal ? 2 : 1.5,
              borderColor: "#171033",
            }}
            className="items-center justify-center"
          >
            <View className="h-1 w-1 rounded-sm bg-white" />
          </View>
        );
        const position = {
          position: "absolute" as const,
          left: piece.col * cell + cell * 0.15 + (piece.token % 2) * 2,
          top: piece.row * cell + cell * 0.15 + Math.floor(piece.token / 2) * 2,
        };
        if (!piece.legal) return <View key={piece.key} style={position}>{body}</View>;
        return (
          <Pressable
            key={piece.key}
            accessibilityRole="button"
            accessibilityLabel={`Move ${piece.seat} token ${piece.token + 1}`}
            onPress={() => onMove?.(piece.token)}
            style={position}
          >
            {body}
          </Pressable>
        );
      })}
    </View>
  );
}
