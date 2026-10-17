import { router } from "expo-router";
import { ArrowRight } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppImage, images } from "@/components/app-image";
import { ArenathronMark } from "@/components/arenathron-mark";
import { PrimaryButton, SecondaryButton } from "@/components/buttons";
import { useAppLayout } from "@/lib/layout";
import { useLivePresence } from "@/hooks/use-catalog";
import { useAuth } from "@/providers/auth-provider";
import { useSessionStore } from "@/stores/session-store";

export default function WelcomeScreen() {
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const { session } = useAuth();
  const presence = useLivePresence();
  const playing = presence.data?.playing ?? 0;
  const playingLabel = !presence.isFetched
    ? "Checking who is playing"
    : presence.data?.readable === false
      ? "Live counts are unavailable"
      : `${playing.toLocaleString("en-NG")} ${playing === 1 ? "person" : "people"} playing now`;
  const { gutter, heroHeight, fontSize, space } = useAppLayout();

  const enter = (intent: "fun" | "funds") => {
    setPlayMode(intent);
    if (intent === "fun") {
      router.replace("/lobby");
      return;
    }
    if (!session) {
      router.push("/sign-in?intent=funds" as "/");
      return;
    }
    router.replace("/age-verification");
  };

  return (
    <SafeAreaView className="flex-1 bg-ink dark:bg-ink-deep" edges={["top", "bottom"]}>
      <ScrollView
        className="flex-1"
        horizontal={false}
        style={{ width: "100%" }}
        contentContainerStyle={{
          width: "100%",
          flexGrow: 1,
          gap: space.medium,
          paddingHorizontal: gutter,
          paddingBottom: 16,
          paddingTop: 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row items-center gap-2.5 py-1.5">
          <View className="h-[42px] w-[42px] items-center justify-center overflow-hidden rounded-[14px] bg-ink-deep">
            <ArenathronMark size={34} />
          </View>
          <Text className="min-w-0 flex-1 font-display text-paper" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: fontSize.title }}>
            Arenathron
          </Text>
          <Text className="text-right font-bold text-[10px] uppercase leading-4 text-mist">
            Your people.{"\n"}Your play.
          </Text>
        </View>
        <View className="overflow-hidden rounded-3xl bg-violet" style={{ height: heroHeight }}>
          <AppImage source={images.gameNight} className="h-full w-full" alt="Game night" />
          <View className="absolute bottom-4 left-4 flex-row items-center gap-1.5 rounded-full bg-ink px-3 py-2">
            <View className="h-[7px] w-[7px] rounded-full bg-lime" />
            <Text className="font-bold text-[11px] text-paper">{playingLabel}</Text>
          </View>
        </View>
        <View className="gap-2.5">
          <Text className="font-display text-paper" style={{ fontSize: fontSize.hero, lineHeight: fontSize.hero + 4 }}>
            Big play.{"\n"}Better together.
          </Text>
          <Text className="font-body text-[14px] leading-[21px] text-mist">
            Ludo, Chess, Whot & Draft. Bring your friends, find your table and make it a game night.
          </Text>
        </View>
        <View className="gap-2.5">
          <PrimaryButton
            label="Start playing for fun"
            icon={<ArrowRight color="#193016" size={22} />}
            onPress={() => enter("fun")}
          />
          <SecondaryButton
            label="Verify for funds play"
            onPress={() => enter("funds")}
          />
        </View>
        <Text className="text-center font-body text-[11px] leading-[16px] text-mist">
          Fun play has no stake. Funds play asks for age and location.
        </Text>
        <View className="flex-row items-center justify-center gap-1.5">
          <View className="h-1.5 w-6 rounded-full bg-lime" />
          <View className="h-1.5 w-1.5 rounded-full bg-track" />
          <View className="h-1.5 w-1.5 rounded-full bg-track" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
