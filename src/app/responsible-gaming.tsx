import { zodResolver } from "@hookform/resolvers/zod";
import { Redirect, router } from "expo-router";
import { HeartHandshake, Pause } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, Switch, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { useLimits } from "@/hooks/use-catalog";
import { formatNairaFromPc, formatPc } from "@/lib/games";
import { lossLimitChoices } from "@/lib/loss-limit";
import { queryClient } from "@/lib/query-client";
import { useAuth } from "@/providers/auth-provider";
import { limitsSchema, type LimitsValues } from "@/schemas/forms";
import { saveLimits } from "@/services/account";
import { useSessionStore } from "@/stores/session-store";

const EXCLUSIONS = [
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
  { id: "6m", label: "6 months" },
] as const;

export default function ResponsibleGamingScreen() {
  const { ready, session, userId } = useAuth();
  const stored = useSessionStore((state) => state.limits);
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const saved = useLimits();
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { control, handleSubmit, watch, setValue, reset } = useForm<LimitsValues>({
    resolver: zodResolver(limitsSchema),
    defaultValues: {
      dailyDepositPc: stored.dailyDepositPc,
      monthlyDepositPc: stored.monthlyDepositPc,
      dailyLossPc: stored.dailyLossPc,
      sessionReminder: stored.sessionReminder,
      exclusion: stored.exclusion,
    },
  });
  const values = watch();
  const lossCapPc = saved.data?.lossCapPc ?? 200;
  const botTier = saved.data?.botTier ?? 1;
  const lossChoices = lossLimitChoices(lossCapPc);
  const depositChoices = lossChoices;
  const monthlyChoices = lossLimitChoices(Math.max(lossCapPc, values.monthlyDepositPc));

  useEffect(() => {
    if (!saved.data) {
      return;
    }
    reset({
      dailyDepositPc: saved.data.dailyDepositPc,
      monthlyDepositPc: saved.data.monthlyDepositPc,
      dailyLossPc: saved.data.dailyLossPc,
      sessionReminder: saved.data.sessionReminder,
      exclusion: saved.data.exclusion,
    });
  }, [reset, saved.data]);

  const onSubmit = handleSubmit(async (next) => {
    if (!userId) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await saveLimits(userId, next);
      await queryClient.invalidateQueries({ queryKey: ["limits", userId] });
      await queryClient.invalidateQueries({ queryKey: ["age", userId] });
      await queryClient.invalidateQueries({ queryKey: ["wallet", userId] });
      router.replace("/lobby");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Limits could not be saved.");
    } finally {
      setSaving(false);
    }
  });

  if (!ready) {
    return null;
  }
  if (!session) {
    return <Redirect href={"/sign-in" as "/"} />;
  }

  return (
    <Screen header={<AppHeader eyebrow="Responsible gaming" title="Your play. Your limits." showBack />}>
        <Text className="font-body text-[13px] leading-5 text-mist">
          Keep game night a good night. Set boundaries before you play with funds.
        </Text>
        <View className="gap-3 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-center justify-between">
            <Text className="font-display-extra text-[20px] text-paper">Spending limits</Text>
            <View className="rounded-full bg-field px-2.5 py-1.5 dark:bg-field-deep">
              <Text className="font-bold text-[11px] text-lime">ACTIVE</Text>
            </View>
          </View>
          <View className="flex-row gap-2.5">
            <LimitBox
              label="Daily deposit"
              amount={formatPc(values.dailyDepositPc)}
              caption={`${formatNairaFromPc(values.dailyDepositPc)} / day`}
              onPress={() => {
                const current = depositChoices.includes(values.dailyDepositPc) ? values.dailyDepositPc : lossCapPc;
                const index = depositChoices.indexOf(current);
                setValue("dailyDepositPc", depositChoices[(index + 1) % depositChoices.length] ?? lossCapPc);
              }}
            />
            <LimitBox
              label="Monthly deposit"
              amount={formatPc(values.monthlyDepositPc)}
              caption={`${formatNairaFromPc(values.monthlyDepositPc)} / month`}
              onPress={() => {
                const current = monthlyChoices.includes(values.monthlyDepositPc) ? values.monthlyDepositPc : monthlyChoices[monthlyChoices.length - 1];
                const index = monthlyChoices.indexOf(current ?? 0);
                setValue("monthlyDepositPc", monthlyChoices[(index + 1) % monthlyChoices.length] ?? current);
              }}
            />
          </View>
          <Pressable
            onPress={() => {
              const current = lossChoices.includes(values.dailyLossPc) ? values.dailyLossPc : lossCapPc;
              const index = lossChoices.indexOf(current);
              const next = lossChoices[(index + 1) % lossChoices.length] ?? lossCapPc;
              setValue("dailyLossPc", next);
            }}
            className="flex-row items-center justify-between"
          >
            <Text className="font-body text-[11px] text-mist">Daily net loss limit</Text>
            <Text className="font-bold text-[12px] text-lime">
              {formatPc(values.dailyLossPc)} · {formatNairaFromPc(values.dailyLossPc)}
            </Text>
          </Pressable>
          <Text className="font-body text-[10px] leading-[15px] text-mist">
            Tier {botTier} cap is {formatPc(lossCapPc)} for daily deposit and daily net loss. You can set a lower limit. You cannot set one above the tier cap. The deposit day resets at midnight WAT.
          </Text>
        </View>
        <View className="gap-2.5 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-center justify-between">
            <View className="gap-1">
              <Text className="font-bold text-[15px] text-paper">Session reminders</Text>
              <Text className="font-body text-[12px] text-mist">Take a pause every 30 minutes</Text>
            </View>
            <Controller
              control={control}
              name="sessionReminder"
              render={({ field: { value, onChange } }) => (
                <Switch
                  value={value}
                  onValueChange={onChange}
                  trackColor={{ false: "#4b3868", true: "#b3f36b" }}
                  thumbColor={value ? "#193016" : "#fcfaff"}
                />
              )}
            />
          </View>
          <Text className="font-body text-[10px] text-mist">Includes time played and funds spent this session.</Text>
        </View>
        <View className="gap-2.5 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-center gap-2">
            <Pause color="#ffd36e" size={18} />
            <Text className="font-bold text-[15px] text-paper">Need a longer break?</Text>
          </View>
          <View className="flex-row gap-1.5">
            {EXCLUSIONS.map((option) => {
              const selected = values.exclusion === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setValue("exclusion", option.id)}
                  className={`h-[34px] flex-1 items-center justify-center rounded-[10px] ${selected ? "bg-violet" : "bg-field dark:bg-field-deep"}`}
                >
                  <Text className="font-bold text-[11px] text-paper">{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text className="font-body text-[10px] leading-[14px] text-mist">
            Self-exclusion blocks funds play and deposits for the full period. Withdrawals stay available.
          </Text>
          <Text className="font-bold text-[12px] text-gold">Review self-exclusion →</Text>
        </View>
        <View className="flex-row items-center gap-3 rounded-2xl bg-card p-3.5 dark:bg-card-deep">
          <HeartHandshake color="#f65ea9" size={25} />
          <View className="flex-1 gap-1">
            <Text className="font-bold text-[13px] text-paper">You don’t have to do it alone</Text>
            <Text className="font-body text-[11px] text-mist">Gambling Therapy · Local support directory</Text>
            <Text className="font-bold text-[11px] text-lime">Get confidential support ↗</Text>
          </View>
        </View>
        {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
        <PrimaryButton label={saving ? "Saving" : "Save my limits"} disabled={saving} onPress={onSubmit} />
        <Pressable
          onPress={() => {
            setPlayMode("fun");
            router.replace("/lobby");
          }}
        >
          <Text className="text-center font-semibold text-[12px] text-mist">Prefer no stakes? Switch to play for fun</Text>
        </Pressable>
    </Screen>
  );
}

function LimitBox({
  label,
  amount,
  caption,
  onPress,
}: {
  label: string;
  amount: string;
  caption: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} className="flex-1 gap-1.5 rounded-xl bg-field p-3 dark:bg-field-deep">
      <Text className="font-body text-[10px] text-mist">{label}</Text>
      <Text className="font-bold text-[19px] text-paper">{amount}</Text>
      <Text className="font-body text-[10px] text-mist">{caption}</Text>
    </Pressable>
  );
}
