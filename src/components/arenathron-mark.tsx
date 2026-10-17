import Svg, { Rect } from "react-native-svg";

const LIME = "#b3f36b";
const INK = "#171033";

interface ArenathronMarkProps {
  size?: number;
  /** Lime structure for an ink field. Ink structure for a lime field. */
  tone?: "onInk" | "onLime";
}

/**
 * Square arena: a lime (or ink) table with four seats.
 * Pink, cyan, gold, and violet are Ludo, Whot, Draft, and Chess.
 * Geometry matches scripts/render-mark.mjs and assets/expo.icon/Assets/arenathron.svg.
 */
export function ArenathronMark({ size = 42, tone = "onInk" }: ArenathronMarkProps) {
  const structure = tone === "onInk" ? LIME : INK;

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Arenathron">
      <Rect x={4} y={4} width={56} height={5} fill={structure} />
      <Rect x={4} y={55} width={56} height={5} fill={structure} />
      <Rect x={4} y={4} width={5} height={56} fill={structure} />
      <Rect x={55} y={4} width={5} height={56} fill={structure} />
      <Rect x={11} y={11} width={10} height={10} fill="#f65ea9" />
      <Rect x={43} y={11} width={10} height={10} fill="#54d8e8" />
      <Rect x={11} y={43} width={10} height={10} fill="#ffd36e" />
      <Rect x={43} y={43} width={10} height={10} fill="#8857f2" />
      <Rect x={24} y={9} width={16} height={46} fill={structure} />
      <Rect x={9} y={24} width={46} height={16} fill={structure} />
    </Svg>
  );
}
