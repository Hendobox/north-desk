import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { DECK, SHAPES, effectName, legalFromView, shapeLabel, type Shape, type WhotView } from "@/games/whot/engine";
import { useResponsive } from "@/lib/layout";

const FACE = {
  circle: "bg-pink",
  triangle: "bg-cyan",
  cross: "bg-gold",
  square: "bg-lime",
  star: "bg-violet",
  whot: "bg-ink",
} as const;

const INK = {
  circle: "text-paper",
  triangle: "text-ink",
  cross: "text-ink",
  square: "text-lime-ink",
  star: "text-paper",
  whot: "text-lime",
} as const;

export function WhotTable({
  view,
  onPlay,
  onMarket,
  readonly = false,
}: {
  view: WhotView | null;
  onPlay?: (action: { card: number; call?: Shape }) => void;
  onMarket?: () => void;
  readonly?: boolean;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const yours = !readonly && view?.phase === "playing" && view.turn === view.you;
  const legal = view && yours ? legalFromView(view) : [];
  const playable = new Set(legal.filter((action) => action.type === "play").map((action) => action.card));

  useEffect(() => {
    setPicked(null);
  }, [view?.turn, view?.top, view?.call, view?.hand.join(",")]);

  const { isSmall, width, gutter } = useResponsive();
  const cardWidth = Math.max(52, Math.floor((width - gutter * 2 - 16) / (isSmall ? 4 : 5)) - 6);
  const cardHeight = Math.round(cardWidth * 1.35);
  const top = view?.top == null ? null : DECK[view.top];
  const marketLabel = view?.pending ? `Pick ${view.pending.amount}` : "Market";

  return (
    <View className="gap-3">
      <View className="items-center gap-2 rounded-3xl bg-card px-4 py-5 dark:bg-card-deep">
        <Text className="font-body text-[11px] text-mist">Market · {view?.market ?? "—"}</Text>
        {top ? <CardFace id={view?.top ?? 0} width={cardWidth} height={cardHeight} /> : <View className="rounded-2xl bg-field dark:bg-field-deep" style={{ width: cardWidth, height: cardHeight }} />}
        {view?.call ? <Text className="font-bold text-[12px] text-lime">Called {shapeLabel(view.call)}</Text> : null}
      </View>
      <View className="w-full flex-row flex-wrap gap-2">
          {(view?.hand ?? []).map((id) => {
            const card = DECK[id];
            const allowed = playable.has(id);
            const name = card ? `${shapeLabel(card.shape)} ${card.number}` : "card";
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={card?.shape === "whot" ? "Play Whot" : `Play ${name.toLowerCase()}`}
                disabled={!allowed}
                onPress={() => {
                  if (!card) return;
                  if (card.shape === "whot") {
                    setPicked(id);
                    return;
                  }
                  setPicked(null);
                  onPlay?.({ card: id });
                }}
                className={allowed ? "" : "opacity-40"}
              >
                <CardFace id={id} selected={picked === id} width={cardWidth} height={cardHeight} />
              </Pressable>
            );
          })}
      </View>
      {picked !== null && yours ? (
        <View className="flex-row flex-wrap gap-2">
          {SHAPES.map((shape) => (
            <Pressable
              key={shape}
              accessibilityRole="button"
              accessibilityLabel={`Call ${shape}`}
              onPress={() => {
                onPlay?.({ card: picked, call: shape });
                setPicked(null);
              }}
              className="rounded-full bg-field px-3 py-2 dark:bg-field-deep"
            >
              <Text className="font-bold text-[12px] text-paper">{shapeLabel(shape)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {yours ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Go to market" onPress={() => onMarket?.()} className="items-center rounded-2xl bg-field py-3 dark:bg-field-deep">
          <Text className="font-bold text-[14px] text-paper">{marketLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function CardFace({ id, selected = false, width, height }: { id: number; selected?: boolean; width: number; height: number }) {
  const card = DECK[id];
  if (!card) return null;
  const caption = effectName(id);
  return (
    <View className={`items-center justify-center rounded-2xl ${FACE[card.shape]} ${selected ? "border-2 border-lime" : ""}`} style={{ width, height }}>
      <Text className={`font-display ${INK[card.shape]}`} style={{ fontSize: Math.max(14, Math.round(width * 0.32)) }}>{card.shape === "whot" ? "WHOT" : card.number}</Text>
      <Text className={`font-body text-[10px] ${INK[card.shape]}`}>{shapeLabel(card.shape)}</Text>
      {caption ? (
        <Text className={`px-1 text-center font-body text-[9px] ${INK[card.shape]}`} numberOfLines={2}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}
