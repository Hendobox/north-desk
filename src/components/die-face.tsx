import { View } from "react-native";

import type { Dice } from "@/games/ludo/engine";

/** Pip indexes in a 3×3 grid, read left to right, top to bottom. */
const PIPS: Record<Dice, readonly number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function DieFace({ value, size = 72 }: { value: Dice | null; size?: number }) {
  const pad = Math.round(size * 0.08);
  const slot = (size - pad * 2 - 4) / 3;
  const pip = Math.max(7, Math.round(slot * 0.55));
  const lit = value ? PIPS[value] : [];
  return (
    <View
      accessibilityLabel={value ? `Dice showing ${value}` : "Dice"}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.18),
        backgroundColor: "#fffdf8",
        borderWidth: 2,
        borderColor: "#171033",
        padding: pad,
      }}
    >
      <View style={{ width: slot * 3, height: slot * 3, flexDirection: "row", flexWrap: "wrap" }}>
        {Array.from({ length: 9 }, (_, index) => (
          <View key={index} style={{ width: slot, height: slot, alignItems: "center", justifyContent: "center" }}>
            {lit.includes(index) ? (
              <View style={{ width: pip, height: pip, borderRadius: pip, backgroundColor: "#171033" }} />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
