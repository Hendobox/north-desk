import { Pressable, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";

import { CENTER, HOME, SEAT_COLOR, TRACK, YARD as YARD_SLOTS } from "@/games/ludo/board-map";
import { SAFE_SQUARES, START_SQUARE, currentSeat, legalMoves, locate, type LudoState, type Seat } from "@/games/ludo/engine";
import { useAppLayout } from "@/lib/layout";

const TRACK_AT = new Map(TRACK.map((cell, index) => [`${cell[0]},${cell[1]}`, index]));
const HOME_AT = new Map<string, Seat>();
for (const [seat, cells] of Object.entries(HOME) as [Seat, readonly (readonly [number, number])[]][]) {
  for (const [row, col] of cells) HOME_AT.set(`${row},${col}`, seat);
}
const START_AT = new Map<string, Seat>();
for (const [seat, index] of Object.entries(START_SQUARE) as [Seat, number][]) {
  const cell = TRACK[index];
  if (cell) START_AT.set(`${cell[0]},${cell[1]}`, seat);
}
const STAR_AT = new Set(
  SAFE_SQUARES.filter((index) => !START_AT.has(`${TRACK[index]?.[0]},${TRACK[index]?.[1]}`)).map((index) => {
    const cell = TRACK[index];
    return cell ? `${cell[0]},${cell[1]}` : "";
  }),
);
const YARDS: { seat: Seat; row: number; col: number }[] = [
  { seat: "pink", row: 0, col: 0 },
  { seat: "cyan", row: 0, col: 9 },
  { seat: "lime", row: 9, col: 9 },
  { seat: "gold", row: 9, col: 0 },
];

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
  const start = START_AT.get(key);
  if (start) return SEAT_COLOR[start];
  const home = HOME_AT.get(key);
  if (home) return SEAT_COLOR[home];
  if (TRACK_AT.has(key) || STAR_AT.has(key)) return "#fffdf8";
  if (row >= 6 && row <= 8 && col >= 6 && col <= 8) return "#fffdf8";
  if ((row < 6 && col < 6) || (row < 6 && col > 8) || (row > 8 && col > 8) || (row > 8 && col < 6)) return "transparent";
  return "#efe6da";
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

  const center = cell * 3;
  return (
    <View style={{ width: boardSize, height: boardSize, backgroundColor: "#241833" }} className="self-center overflow-hidden rounded-[18px]">
      {Array.from({ length: 15 }, (_, row) => (
        <View key={row} style={{ height: cell, flexDirection: "row" }}>
          {Array.from({ length: 15 }, (_, col) => {
            const key = `${row},${col}`;
            const onPath = TRACK_AT.has(key) || HOME_AT.has(key) || START_AT.has(key);
            return (
              <View
                key={col}
                style={{
                  width: cell,
                  height: cell,
                  backgroundColor: paint(row, col),
                  borderWidth: onPath ? 0.5 : 0,
                  borderColor: "#e4d4c4",
                }}
              />
            );
          })}
        </View>
      ))}
      {YARDS.map((yard) => (
        <Yard key={yard.seat} seat={yard.seat} cell={cell} row={yard.row} col={yard.col} />
      ))}
      <View style={{ position: "absolute", left: 6 * cell, top: 6 * cell, width: center, height: center }}>
        <Svg width={center} height={center}>
          <Polygon points={`0,0 ${center / 2},${center / 2} 0,${center}`} fill={SEAT_COLOR.pink} />
          <Polygon points={`0,0 ${center},${0} ${center / 2},${center / 2}`} fill={SEAT_COLOR.cyan} />
          <Polygon points={`${center},0 ${center},${center} ${center / 2},${center / 2}`} fill={SEAT_COLOR.lime} />
          <Polygon points={`0,${center} ${center},${center} ${center / 2},${center / 2}`} fill={SEAT_COLOR.gold} />
        </Svg>
      </View>
      {[...STAR_AT].map((key) => {
        const [row, col] = key.split(",").map(Number);
        return <Star key={key} left={col * cell} top={row * cell} size={cell} />;
      })}
      {drawn.map((piece) => {
        const size = cell * (piece.legal ? 0.86 : 0.74);
        const body = (
          <View
            style={{
              width: size,
              height: size,
              borderRadius: size,
              backgroundColor: SEAT_COLOR[piece.seat],
              borderWidth: piece.legal ? 3 : 2,
              borderColor: piece.legal ? "#f4ffe4" : "#171033",
            }}
            className="items-center justify-center"
          >
            <View
              style={{
                width: size * 0.38,
                height: size * 0.38,
                borderRadius: size,
                backgroundColor: "#fffdf8",
              }}
            />
          </View>
        );
        const position = {
          position: "absolute" as const,
          left: piece.col * cell + (cell - size) / 2,
          top: piece.row * cell + (cell - size) / 2,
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

function Yard({ seat, cell, row, col }: { seat: Seat; cell: number; row: number; col: number }) {
  const span = cell * 6;
  const well = cell * 4.15;
  return (
    <View
      style={{
        position: "absolute",
        left: col * cell,
        top: row * cell,
        width: span,
        height: span,
        backgroundColor: SEAT_COLOR[seat],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: well,
          height: well,
          borderRadius: cell * 0.85,
          backgroundColor: "#fffdf8",
        }}
      />
    </View>
  );
}

function Star({ left, top, size }: { left: number; top: number; size: number }) {
  const r = size * 0.28;
  const cx = size / 2;
  const cy = size / 2;
  const points = Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 === 0 ? r : r * 0.42;
    const angle = -Math.PI / 2 + index * (Math.PI / 5);
    return `${cx + radius * Math.cos(angle)},${cy + radius * Math.sin(angle)}`;
  }).join(" ");
  return (
    <View pointerEvents="none" style={{ position: "absolute", left, top, width: size, height: size }}>
      <Svg width={size} height={size}>
        <Polygon points={points} fill="#ffd36e" />
      </Svg>
    </View>
  );
}
