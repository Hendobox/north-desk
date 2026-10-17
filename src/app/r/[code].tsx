import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { Text, View } from "react-native";

import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { useAuth } from "@/providers/auth-provider";
import { useSessionStore } from "@/stores/session-store";

export default function ReferralLinkScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const referralCode = (Array.isArray(code) ? code[0] : code ?? "").toUpperCase();
  const { ready, session } = useAuth();
  const setPendingReferralCode = useSessionStore((state) => state.setPendingReferralCode);

  useEffect(() => {
    if (!ready || session || !referralCode) return;
    setPendingReferralCode(referralCode);
    router.replace("/sign-in");
  }, [ready, referralCode, session, setPendingReferralCode]);

  if (!ready || !session) {
    return null;
  }

  return (
    <Screen>
      <View className="gap-4 rounded-3xl bg-card px-5 py-8 dark:bg-card-deep">
        <Text className="font-display text-[24px] text-paper">You're already signed in</Text>
        <Text className="font-body text-[13px] leading-5 text-mist">
          You're already signed in. Share your own code to invite friends.
        </Text>
        <PrimaryButton label="Your referral code" onPress={() => router.replace("/referral")} />
      </View>
    </Screen>
  );
}
