import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Share, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { referralLink, referralShareMessage } from "@/lib/referral";
import { useAuth } from "@/providers/auth-provider";
import { fetchReferralProfile } from "@/services/referrals";

export default function ReferralScreen() {
  const { userId } = useAuth();
  const referral = useQuery({
    queryKey: ["referral", userId],
    queryFn: () => fetchReferralProfile(userId as string),
    enabled: Boolean(userId),
  });
  const [copied, setCopied] = useState(false);
  const code = referral.data?.code ?? "";
  const link = code ? referralLink(code) : "";

  const copy = async () => {
    if (!code || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(code);
    setCopied(true);
  };

  return (
    <Screen header={<AppHeader eyebrow="Referral" title="Invite a friend" showBack />}>
      {!userId ? (
        <View className="gap-3">
          <Text className="font-body text-[13px] text-mist">Sign in to see your referral code.</Text>
          <PrimaryButton label="Sign in" onPress={() => router.push("/sign-in")} />
        </View>
      ) : (
        <View className="gap-4">
          <Pressable onPress={copy} className="items-center gap-1 rounded-3xl bg-card px-4 py-6 dark:bg-card-deep">
            <Text className="font-body text-[11px] text-mist">{copied ? "Copied" : "Tap to copy"}</Text>
            <Text className="font-display text-[32px] text-paper" selectable>
              {code || (referral.isLoading ? "…" : "No code yet")}
            </Text>
            {link ? <Text className="text-center font-body text-[12px] text-lime">{link}</Text> : null}
          </Pressable>
          <PrimaryButton
            label="Share"
            disabled={!code}
            onPress={() => {
              if (!code) return;
              void Share.share({ message: referralShareMessage(code) });
            }}
          />
          <Text className="font-body text-[12px] leading-5 text-mist">
            You earn 0.5% of a referred friend's winnings, paid as play coins.
          </Text>
          <View className="gap-2">
            <Text className="font-display-extra text-[18px] text-paper">Friends who joined</Text>
            {(referral.data?.referred ?? []).length === 0 ? (
              <Text className="font-body text-[12px] text-mist">No one has used your code yet.</Text>
            ) : (
              referral.data?.referred.map((person) => (
                <View key={person.handle} className="flex-row items-center justify-between rounded-2xl bg-card px-4 py-3 dark:bg-card-deep">
                  <Text className="font-semibold text-[13px] text-paper">{person.handle}</Text>
                  <Text className="font-body text-[11px] text-mist">
                    {new Date(person.joinedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </Text>
                </View>
              ))
            )}
          </View>
          <View className="gap-2">
            <Text className="font-display-extra text-[18px] text-paper">Referral credits</Text>
            {(referral.data?.events ?? []).length === 0 ? (
              <Text className="font-body text-[12px] text-mist">No referral credits yet.</Text>
            ) : (
              referral.data?.events.map((event) => (
                <View key={event.id} className="flex-row items-center justify-between rounded-2xl bg-card px-4 py-3 dark:bg-card-deep">
                  <View className="flex-1">
                    <Text className="font-semibold text-[13px] text-paper">{event.matchId.slice(0, 12)}</Text>
                    <Text className="font-body text-[11px] text-mist">
                      {new Date(event.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </Text>
                  </View>
                  <Text className="font-bold text-[13px] text-lime">+{event.amountPc.toLocaleString("en-NG")} PC</Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}
    </Screen>
  );
}
