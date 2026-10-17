import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { legalMoves, squareName, type ChessMove, type ChessState, type Color, type Kind, type Promotion } from "@/games/chess/engine";
import { useAppLayout } from "@/lib/layout";

const LIGHT = "#f1e7ff";
const DARK = "#9a7fbd";

const GLYPH: Record<Color, Record<Kind, string>> = {
  white: { king: "♔", queen: "♕", rook: "♖", bishop: "♗", knight: "♘", pawn: "♙" },
  black: { king: "♚", queen: "♛", rook: "♜", bishop: "♝", knight: "♞", pawn: "♟" },
};

const PROMOTION_LABEL: Record<Promotion, string> = {
  queen: "Queen",
  rook: "Rook",
  bishop: "Bishop",
  knight: "Knight",
};

export function ChessTable({
  state,
  you,
  onMove,
  readonly = false,
}: {
  state: ChessState | null;
  you: Color;
  onMove?: (move: ChessMove) => void;
  readonly?: boolean;
}) {
  const { boardSize } = useAppLayout();
  const cell = boardSize / 8;
  const [selected, setSelected] = useState<number | null>(null);
  const [promoteTo, setPromoteTo] = useState<number | null>(null);
  const yours = !readonly && state?.phase === "playing" && state.turn === you;
  const legal = state && yours ? legalMoves(state) : [];
  const ranks = you === "white" ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const files = you === "white" ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  useEffect(() => {
    setSelected(null);
    setPromoteTo(null);
  }, [state?.turn, state?.phase, state?.fullmove]);

  const promotions =
    selected === null || promoteTo === null
      ? []
      : legal.filter((candidate) => candidate.from === selected && candidate.to === promoteTo && candidate.promotion);

  return (
    <View className="gap-3 self-center" style={{ width: boardSize }}>
      <View className="overflow-hidden rounded-[10px]" style={{ width: boardSize, height: boardSize }}>
        {ranks.map((rank) => (
          <View key={rank} style={{ height: cell, flexDirection: "row" }}>
            {files.map((file) => {
              const square = rank * 8 + file;
              const piece = state?.board[square] ?? null;
              const dark = (rank + file) % 2 === 1;
              const fromHere = legal.filter((candidate) => candidate.from === square);
              const target = selected === null ? undefined : legal.find((candidate) => candidate.from === selected && candidate.to === square);
              const label = piece
                ? `${squareName(square)} ${piece.color} ${piece.kind}`
                : target
                  ? `Move to ${squareName(square)}`
                  : squareName(square);
              return (
                <Pressable
                  key={square}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  onPress={() => {
                    if (!state || !yours) return;
                    if (target) {
                      if (target.promotion) {
                        setPromoteTo(square);
                        return;
                      }
                      onMove?.(target);
                      setSelected(null);
                      return;
                    }
                    if (fromHere.length > 0) {
                      setSelected(square);
                      setPromoteTo(null);
                      return;
                    }
                    setSelected(null);
                    setPromoteTo(null);
                  }}
                  style={{
                    width: cell,
                    height: cell,
                    backgroundColor: selected === square ? "#d7f5a4" : dark ? DARK : LIGHT,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {piece ? (
                    <Text
                      allowFontScaling
                      maxFontSizeMultiplier={1}
                      style={{
                        fontSize: cell * 0.62,
                        color: piece.color === "white" ? "#fcfaff" : "#171033",
                        textShadowColor: piece.color === "white" ? "#171033" : "#fcfaff",
                        textShadowRadius: 3,
                        textShadowOffset: { width: 0, height: 0 },
                      }}
                    >
                      {GLYPH[piece.color][piece.kind]}
                    </Text>
                  ) : null}
                  {target && !piece ? (
                    <View style={{ width: cell * 0.28, height: cell * 0.28, borderRadius: cell, backgroundColor: "#193016", opacity: 0.45 }} />
                  ) : null}
                  {target && piece ? (
                    <View
                      pointerEvents="none"
                      style={{
                        position: "absolute",
                        width: cell * 0.82,
                        height: cell * 0.82,
                        borderRadius: cell,
                        borderWidth: 2,
                        borderColor: "#193016",
                      }}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {promotions.length > 0 ? (
        <View className="flex-row gap-2">
          {promotions.map((candidate) => (
            <Pressable
              key={candidate.promotion}
              accessibilityRole="button"
              accessibilityLabel={`Promote to ${candidate.promotion}`}
              onPress={() => {
                onMove?.(candidate);
                setSelected(null);
                setPromoteTo(null);
              }}
              className="h-10 flex-1 items-center justify-center rounded-xl bg-lime"
            >
              <Text className="font-bold text-[12px] text-lime-ink">{candidate.promotion ? PROMOTION_LABEL[candidate.promotion] : ""}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
