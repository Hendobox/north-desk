import { Text, View } from "react-native";

const LIGHT = "#f1e7ff";
const DARK = "#9a7fbd";

const RANKS = [
  ["♜", "♞", "♝", "♛", "♚", "♝", "♞", "♜"],
  ["♟", "♟", "♟", "", "", "♟", "♟", "♟"],
  ["", "", "", "", "♟", "", "", ""],
  ["", "", "", "♟", "", "", "", ""],
  ["", "", "", "", "♙", "", "", ""],
  ["", "", "", "", "", "♘", "", ""],
  ["♙", "♙", "♙", "♙", "", "♙", "♙", "♙"],
  ["♖", "♘", "♗", "♕", "♔", "♗", "", "♖"],
];

export function ChessBoard() {
  return (
    <View className="aspect-square w-full overflow-hidden rounded-[10px]">
      {RANKS.map((rank, row) => (
        <View key={row} className="flex-1 flex-row">
          {rank.map((piece, col) => {
            const dark = (row + col) % 2 === 1;
            return (
              <View
                key={col}
                style={{ backgroundColor: dark ? DARK : LIGHT }}
                className="flex-1 items-center justify-center"
              >
                {piece ? (
                  <Text className={`text-[16px] ${dark ? "text-paper" : "text-ink"}`}>{piece}</Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
