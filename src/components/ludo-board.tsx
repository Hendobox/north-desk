import { View } from "react-native";

import { useAppLayout } from "@/lib/layout";

function Nest({ color, token = false }: { color: string; token?: boolean }) {
  return (
    <View style={{ backgroundColor: color }} className="flex-[6] items-center justify-center">
      <View className="h-[66%] w-[66%] items-center justify-start rounded-2xl bg-board p-3">
        {token ? <Token color={color} /> : null}
      </View>
    </View>
  );
}

function Token({ color }: { color: string }) {
  return (
    <View
      style={{ backgroundColor: color }}
      className="h-[18px] w-[18px] items-center justify-center rounded-[9px] border-2 border-[#31264a]"
    >
      <View className="h-1 w-1 rounded-sm bg-white" />
    </View>
  );
}

function Cells({
  tint,
  axis,
}: {
  tint: string;
  axis: "row" | "column";
}) {
  const cells = [0, 1, 2, 3, 4, 5];
  return (
    <View className={axis === "column" ? "flex-[3]" : "flex-[3] flex-row"}>
      {cells.map((index) => (
        <View key={index} className={axis === "column" ? "flex-1 flex-row" : "flex-1"}>
          {[0, 1, 2].map((lane) => {
            const colored = axis === "column" ? lane === 1 : lane === 1;
            const showToken =
              (axis === "column" && tint === "#ffd36e" && index === 2 && lane === 1) ||
              (axis === "row" && tint === "#b3f36b" && index === 1 && lane === 1) ||
              (axis === "row" && tint === "#f65ea9" && index === 4 && lane === 1);
            return (
              <View
                key={lane}
                style={{ backgroundColor: colored ? tint : "#f6f0ff", borderColor: "#ddd4ea" }}
                className="flex-1 items-center justify-center border-[0.5px]"
              >
                {showToken ? <Token color={tint} /> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function LudoBoard() {
  const { boardSize } = useAppLayout();

  return (
    <View
      style={{ width: boardSize }}
      className="aspect-square self-center overflow-hidden rounded-[18px] bg-board"
    >
      <View className="flex-[6] flex-row">
        <Nest color="#f65ea9" token />
        <Cells tint="#54d8e8" axis="column" />
        <Nest color="#54d8e8" token />
      </View>
      <View className="flex-[3] flex-row">
        <Cells tint="#f65ea9" axis="row" />
        <View className="flex-[3] bg-[#efe6ff]" />
        <Cells tint="#b3f36b" axis="row" />
      </View>
      <View className="flex-[6] flex-row">
        <Nest color="#ffd36e" token />
        <Cells tint="#ffd36e" axis="column" />
        <Nest color="#b3f36b" />
      </View>
    </View>
  );
}
