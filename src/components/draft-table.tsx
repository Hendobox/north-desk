import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { legalMoves, squareName, type Color, type DraftMove, type DraftState, type Kind } from "@/games/draft/engine";
import { useAppLayout } from "@/lib/layout";

const LIGHT = "#f1e7ff";
const DARK = "#9a7fbd";

export function DraftTable({
  state,
  you,
  onMove,
  readonly = false,
}: {
  state: DraftState | null;
  you: Color;
  onMove?: (action: DraftMove) => void;
  readonly?: boolean;
}) {
  const { boardSize } = useAppLayout();
  const cell = boardSize / 10;
  const [selected, setSelected] = useState<number | null>(null);
  const [taken, setTaken] = useState<number[]>([]);
  const yours = !readonly && state?.phase === "playing" && state.turn === you;
  const legal = state && yours ? legalMoves(state) : [];
  const ranks = you === "white" ? [9, 8, 7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const files = you === "white" ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const chain =
    selected === null
      ? []
      : legal.filter(
          (candidate) =>
            candidate.from === selected &&
            candidate.path.length > taken.length &&
            taken.every((square, index) => candidate.path[index] === square),
        );

  useEffect(() => {
    setSelected(null);
    setTaken([]);
  }, [state]);

  return (
    <View className="self-center overflow-hidden rounded-[10px]" style={{ width: boardSize, height: boardSize }}>
      {ranks.map((rank) => (
        <View key={rank} style={{ height: cell, flexDirection: "row" }}>
          {files.map((file) => {
            const square = rank * 10 + file;
            const piece = state?.board[square] ?? null;
            const dark = (rank + file) % 2 === 1;
            const next = chain.some((candidate) => candidate.path[taken.length] === square);
            const own = piece?.color === you && legal.some((candidate) => candidate.from === square);
            const label = piece
              ? `${squareName(square)} ${piece.color} ${piece.kind}`
              : next
                ? `Move to ${squareName(square)}`
                : squareName(square);
            return (
              <Pressable
                key={square}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => {
                  if (!yours) return;
                  if (next) {
                    const extended = [...taken, square];
                    const rest = chain.filter((candidate) => candidate.path[taken.length] === square);
                    const finished = rest.length === 1 && rest[0]?.path.length === extended.length ? rest[0] : null;
                    if (finished) {
                      onMove?.(finished);
                      setSelected(null);
                      setTaken([]);
                      return;
                    }
                    setTaken(extended);
                    return;
                  }
                  if (own) {
                    setSelected(square);
                    setTaken([]);
                  }
                }}
                style={{ width: cell, height: cell, backgroundColor: dark ? DARK : LIGHT }}
                className="items-center justify-center"
              >
                {selected === square ? (
                  <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: "#ffd36e" }} />
                ) : null}
                {piece ? <Disc color={piece.color} kind={piece.kind} size={cell * 0.72} /> : null}
                {next ? <View className="h-2 w-2 rounded-full bg-lime" /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Disc({ color, kind, size }: { color: Color; kind: Kind; size: number }) {
  const ink = color === "white";
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: ink ? "#fcfaff" : "#171033",
        borderWidth: 2,
        borderColor: ink ? "#171033" : "#fcfaff",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {kind === "king" ? (
        <View
          style={{
            width: size * 0.42,
            height: size * 0.42,
            borderRadius: size,
            backgroundColor: "#ffd36e",
          }}
        />
      ) : null}
    </View>
  );
}
