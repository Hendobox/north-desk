import { Image, type ImageSource } from "expo-image";
import { cssInterop } from "nativewind";

cssInterop(Image, { className: "style" });

interface AppImageProps {
  source: ImageSource;
  className?: string;
  alt?: string;
}

export function AppImage({ source, className, alt = "" }: AppImageProps) {
  return <Image source={source} className={className} accessibilityLabel={alt} contentFit="cover" />;
}

export const images = {
  gameNight: require("../../assets/images/game-night.png"),
  ludo: require("../../assets/images/game-ludo.png"),
  chess: require("../../assets/images/game-chess.png"),
  whot: require("../../assets/images/game-whot.png"),
  draft: require("../../assets/images/game-draft.png"),
  ada: require("../../assets/images/avatar-ada.png"),
  tobi: require("../../assets/images/avatar-tobi.png"),
  zuri: require("../../assets/images/avatar-zuri.png"),
  emeka: require("../../assets/images/avatar-emeka.png"),
} as const;

export type AvatarKey = "ada" | "tobi" | "zuri" | "emeka";
