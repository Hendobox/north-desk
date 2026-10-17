import { router, useLocalSearchParams } from "expo-router";
import { Award, Sparkles } from "lucide-react-native";
import { Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PlayerMark } from "@/components/player-mark";
import { PrimaryButton, SecondaryButton } from "@/components/buttons";
import { SafetyLink } from "@/components/safety-link";
import { Screen } from "@/components/screen";
import { useProfile } from "@/hooks/use-catalog";
import { useSessionStore } from "@/stores/session-store";

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const won = id !== "loss";
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const profile = useProfile();
  const youName = profile.data?.displayName.split(" ")[0] ?? "You";

  return (
    <Screen
      header={
        <AppHeader
          eyebrow={won ? "L-204 · Win outcome" : "L-204 · Loss outcome"}
          title="That’s a wrap!"
          showBack
        />
      }
    >
        <View className={`min-h-[188px] items-center justify-center gap-1.5 rounded-3xl px-4 py-6 ${won ? "bg-violet" : "bg-card dark:bg-card-deep"}`}>
          {won ? <Sparkles color="#fcfaff" size={25} /> : null}
          <PlayerMark name={youName} size={68} />
          <Text className="font-display text-[30px] text-paper" numberOfLines={2}>
            {won ? `You won, ${youName}!` : "Tobi takes this one"}
          </Text>
          <Text className={`font-body text-[12px] ${won ? "text-paper" : "text-mist"}`}>
            {won ? "All 4 tokens home. Nicely played." : "You finished 2nd. Thanks for a good game."}
          </Text>
        </View>
        <View className="gap-2.5 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-center justify-between">
            <Text className="font-bold text-[13px] text-paper">Your settled result</Text>
            <Text className="font-semibold text-[10px] text-lime">COMPLETE ✓</Text>
          </View>
          <Text className={`font-display text-[37px] ${won ? "text-lime" : "text-loss"}`}>
            {won ? "+280 PC net" : "−100 PC net"}
          </Text>
          <Line label="Your entry stake" value="100 PC · ₦1,000" />
          <Line label="Payout credited · includes stake" value={won ? "380 PC · ₦3,800" : "0 PC"} />
          <Line label="Wallet before match" value="2,400 PC" />
          <Line label="Wallet now" value={won ? "2,680 PC · ₦26,800" : "2,300 PC · ₦23,000"} accent />
          <Text className="font-body text-[10px] leading-[14px] text-mist">
            {won
              ? `400 PC pool − 20 PC platform fee = 380 PC to ${youName}.`
              : "400 PC pool − 20 PC platform fee = 380 PC to Tobi."}
          </Text>
        </View>
        <View className="flex-row gap-1.5">
          {(won ? [`1 · ${youName}`, "2 · Tobi", "3 · Zuri", "4 · Emeka"] : ["1 · Tobi", `2 · ${youName}`, "3 · Zuri", "4 · Emeka"]).map(
            (place, index) => (
              <View key={place} className="h-[34px] flex-1 items-center justify-center rounded-[10px] bg-card dark:bg-card-deep">
                <Text className={`font-semibold text-[10px] ${index === 0 ? "text-gold" : "text-mist"}`} numberOfLines={1}>
                  {place}
                </Text>
              </View>
            ),
          )}
        </View>
        <View className="flex-row items-center gap-2.5 rounded-2xl bg-card p-3 dark:bg-card-deep">
          {won ? <Award color="#ffd36e" size={24} /> : <Sparkles color="#b3f36b" size={24} />}
          <View className="flex-1">
            <Text className="font-bold text-[13px] text-paper">
              {won ? "+40 XP · Home runner badge" : "+10 XP · Match completed"}
            </Text>
            <Text className="font-body text-[10px] text-mist">Profile rewards only · No cash value</Text>
          </View>
        </View>
        {won ? (
          <View className="gap-2.5">
            <PrimaryButton label="Back to the lobby" onPress={() => router.replace("/lobby")} />
            <SecondaryButton label="Share the good game" onPress={() => router.replace("/lobby")} />
          </View>
        ) : (
          <View className="gap-2.5">
            <PrimaryButton
              label="Play for fun · no stakes"
              onPress={() => {
                setPlayMode("fun");
                router.replace("/lobby");
              }}
            />
            <SecondaryButton label="Take a break · back to lobby" onPress={() => router.replace("/lobby")} />
          </View>
        )}
        <SafetyLink note="PC = Play coins · 1 PC = ₦10 · Funds play has risk." />
    </Screen>
  );
}

function Line({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="flex-1 font-body text-[13px] text-mist">{label}</Text>
      <Text className={`font-bold text-[14px] ${accent ? "text-lime" : "text-paper"}`}>{value}</Text>
    </View>
  );
}
